-- 0007_order_items_rls.sql — RLS em order_items com isolamento por empresa
-- Adiciona policy que restringe acesso a itens de pedidos da empresa do usuário autenticado.

ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS order_items_empresa ON order_items;

CREATE POLICY order_items_empresa ON order_items
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM orders o
      JOIN usuarios u ON u.empresa_id = o.empresa_id
      WHERE o.id = order_items.order_id
        AND u.id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM orders o
      JOIN usuarios u ON u.empresa_id = o.empresa_id
      WHERE o.id = order_items.order_id
        AND u.id = auth.uid()
    )
  );

-- Comentário para documentação futura
COMMENT ON POLICY order_items_empresa ON order_items IS
  'Apenas usuários autenticados vinculados à empresa do pedido podem ver ou alterar itens.';
