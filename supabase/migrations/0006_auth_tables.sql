-- 0006_auth_tables.sql — Tabelas de autenticação, empresas e isolamento multi-tenant
-- Empresas (tenants)
CREATE TABLE IF NOT EXISTS empresas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome TEXT NOT NULL,
  ativo BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Usuários (vinculados ao Supabase Auth via id)
CREATE TABLE IF NOT EXISTS usuarios (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  nome TEXT,
  role TEXT NOT NULL DEFAULT 'funcionario' CHECK (role IN ('admin', 'funcionario')),
  empresa_id UUID REFERENCES empresas(id),
  mfa_enabled BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Vinculo muitos-para-muitos usuario/empresa (para usuarios em varias empresas)
CREATE TABLE IF NOT EXISTS usuarios_empresas (
  usuario_id UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  empresa_id UUID NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  role_na_empresa TEXT NOT NULL DEFAULT 'funcionario' CHECK (role_na_empresa IN ('admin', 'funcionario')),
  PRIMARY KEY (usuario_id, empresa_id)
);

-- Coluna empresa_id em tabelas existentes (se ainda não existir)
ALTER TABLE dining_tables ADD COLUMN IF NOT EXISTS empresa_id UUID REFERENCES empresas(id);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS empresa_id UUID REFERENCES empresas(id);
ALTER TABLE products ADD COLUMN IF NOT EXISTS empresa_id UUID REFERENCES empresas(id);
ALTER TABLE categories ADD COLUMN IF NOT EXISTS empresa_id UUID REFERENCES empresas(id);
ALTER TABLE cash_registers ADD COLUMN IF NOT EXISTS empresa_id UUID REFERENCES empresas(id);

-- Índices para performance nas consultas por empresa
CREATE INDEX IF NOT EXISTS idx_dining_tables_empresa_id ON dining_tables(empresa_id);
CREATE INDEX IF NOT EXISTS idx_orders_empresa_id ON orders(empresa_id);
CREATE INDEX IF NOT EXISTS idx_products_empresa_id ON products(empresa_id);
CREATE INDEX IF NOT EXISTS idx_categories_empresa_id ON categories(empresa_id);
CREATE INDEX IF NOT EXISTS idx_cash_registers_empresa_id ON cash_registers(empresa_id);
CREATE INDEX IF NOT EXISTS idx_usuarios_empresa_id ON usuarios(empresa_id);
CREATE INDEX IF NOT EXISTS idx_usuarios_empresas_empresa_id ON usuarios_empresas(empresa_id);
CREATE INDEX IF NOT EXISTS idx_usuarios_empresas_usuario_id ON usuarios_empresas(usuario_id);

-- Habilitar RLS nas tabelas privadas
ALTER TABLE dining_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE cash_registers ENABLE ROW LEVEL SECURITY;
ALTER TABLE usuarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE empresas ENABLE ROW LEVEL SECURITY;
ALTER TABLE usuarios_empresas ENABLE ROW LEVEL SECURITY;

------------------------------------------------------------------
-- POLICIES DE RLS
------------------------------------------------------------------

-- Empresas: admin vê todas, funcionario vê apenas empresas vinculadas
DROP POLICY IF EXISTS empresas_admin_all ON empresas;
CREATE POLICY empresas_admin_all ON empresas
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM usuarios WHERE id = auth.uid() AND role = 'admin'));

DROP POLICY IF EXISTS empresas_funcionario_vinculado ON empresas;
CREATE POLICY empresas_funcionario_vinculado ON empresas
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM usuarios_empresas ue WHERE ue.usuario_id = auth.uid() AND ue.empresa_id = empresas.id));

-- Usuarios: admin vê todos, funcionario vê apenas o proprio
DROP POLICY IF EXISTS usuarios_admin_all ON usuarios;
CREATE POLICY usuarios_admin_all ON usuarios
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM usuarios WHERE id = auth.uid() AND role = 'admin'));

DROP POLICY IF EXISTS usuarios_own ON usuarios;
CREATE POLICY usuarios_own ON usuarios
  FOR SELECT TO authenticated
  USING (id = auth.uid());

-- dining_tables: apenas empresa vinculada
DROP POLICY IF EXISTS dining_tables_empresa ON dining_tables;
CREATE POLICY dining_tables_empresa ON dining_tables
  FOR ALL TO authenticated
  USING (empresa_id = (SELECT empresa_id FROM usuarios WHERE id = auth.uid())
    OR EXISTS (SELECT 1 FROM usuarios WHERE id = auth.uid() AND role = 'admin'))
  WITH CHECK (empresa_id = (SELECT empresa_id FROM usuarios WHERE id = auth.uid())
    OR EXISTS (SELECT 1 FROM usuarios WHERE id = auth.uid() AND role = 'admin'));

-- orders: apenas empresa vinculada
DROP POLICY IF EXISTS orders_empresa ON orders;
CREATE POLICY orders_empresa ON orders
  FOR ALL TO authenticated
  USING (empresa_id = (SELECT empresa_id FROM usuarios WHERE id = auth.uid())
    OR EXISTS (SELECT 1 FROM usuarios WHERE id = auth.uid() AND role = 'admin'))
  WITH CHECK (empresa_id = (SELECT empresa_id FROM usuarios WHERE id = auth.uid())
    OR EXISTS (SELECT 1 FROM usuarios WHERE id = auth.uid() AND role = 'admin'));

-- products: apenas empresa vinculada
DROP POLICY IF EXISTS products_empresa ON products;
CREATE POLICY products_empresa ON products
  FOR ALL TO authenticated
  USING (empresa_id = (SELECT empresa_id FROM usuarios WHERE id = auth.uid())
    OR EXISTS (SELECT 1 FROM usuarios WHERE id = auth.uid() AND role = 'admin'))
  WITH CHECK (empresa_id = (SELECT empresa_id FROM usuarios WHERE id = auth.uid())
    OR EXISTS (SELECT 1 FROM usuarios WHERE id = auth.uid() AND role = 'admin'));

-- categories: apenas empresa vinculada
DROP POLICY IF EXISTS categories_empresa ON categories;
CREATE POLICY categories_empresa ON categories
  FOR ALL TO authenticated
  USING (empresa_id = (SELECT empresa_id FROM usuarios WHERE id = auth.uid())
    OR EXISTS (SELECT 1 FROM usuarios WHERE id = auth.uid() AND role = 'admin'))
  WITH CHECK (empresa_id = (SELECT empresa_id FROM usuarios WHERE id = auth.uid())
    OR EXISTS (SELECT 1 FROM usuarios WHERE id = auth.uid() AND role = 'admin'));

-- cash_registers: apenas empresa vinculada
DROP POLICY IF EXISTS cash_registers_empresa ON cash_registers;
CREATE POLICY cash_registers_empresa ON cash_registers
  FOR ALL TO authenticated
  USING (empresa_id = (SELECT empresa_id FROM usuarios WHERE id = auth.uid())
    OR EXISTS (SELECT 1 FROM usuarios WHERE id = auth.uid() AND role = 'admin'))
  WITH CHECK (empresa_id = (SELECT empresa_id FROM usuarios WHERE id = auth.uid())
    OR EXISTS (SELECT 1 FROM usuarios WHERE id = auth.uid() AND role = 'admin'));

-- usuarios_empresas: apenas own ou admin
DROP POLICY IF EXISTS usuarios_empresas_own ON usuarios_empresas;
CREATE POLICY usuarios_empresas_own ON usuarios_empresas
  FOR ALL TO authenticated
  USING (usuario_id = auth.uid()
    OR EXISTS (SELECT 1 FROM usuarios WHERE id = auth.uid() AND role = 'admin'));


------------------------------------------------------------------
-- Tabela de sessões (Redis é o store primário; esta tabela é apenas auditoria opcional)
------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES usuarios(id),
  empresa_id UUID REFERENCES empresas(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
