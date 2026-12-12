-- ============================================================================
-- ESQUEMA DE BASE DE DATOS - CENTRO DE SALUD SAN GABRIEL (SUPABASE POSTGRESQL)
-- ============================================================================

CREATE TABLE IF NOT EXISTS usuarios (
  id SERIAL PRIMARY KEY,
  username VARCHAR(50) UNIQUE NOT NULL,
  password VARCHAR(100) NOT NULL,
  nombre_completo VARCHAR(120) NOT NULL,
  rol VARCHAR(20) NOT NULL CHECK (rol IN ('admin', 'admision', 'medico')),
  activo BOOLEAN DEFAULT TRUE,
  creado_en TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS especialidades (
  id SERIAL PRIMARY KEY,
  nombre VARCHAR(100) UNIQUE NOT NULL,
  descripcion TEXT,
  activa BOOLEAN DEFAULT TRUE,
  creado_en TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS medicos (
  id SERIAL PRIMARY KEY,
  cmp VARCHAR(20) UNIQUE NOT NULL,
  nombres VARCHAR(100) NOT NULL,
  apellidos VARCHAR(100) NOT NULL,
  especialidad_id INT REFERENCES especialidades(id) ON DELETE RESTRICT,
  telefono VARCHAR(20),
  disponible BOOLEAN DEFAULT TRUE,
  creado_en TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pacientes (
  id SERIAL PRIMARY KEY,
  dni VARCHAR(15) UNIQUE NOT NULL,
  nombres VARCHAR(100) NOT NULL,
  apellidos VARCHAR(100) NOT NULL,
  fecha_nacimiento DATE,
  telefono VARCHAR(20),
  correo VARCHAR(120),
  direccion VARCHAR(200),
  creado_en TIMESTAMP DEFAULT NOW(),
  actualizado_en TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS citas (
  id SERIAL PRIMARY KEY,
  paciente_id INT NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
  medico_id INT NOT NULL REFERENCES medicos(id) ON DELETE RESTRICT,
  especialidad_id INT NOT NULL REFERENCES especialidades(id) ON DELETE RESTRICT,
  fecha DATE NOT NULL,
  hora TIME NOT NULL,
  estado VARCHAR(20) NOT NULL DEFAULT 'PROGRAMADA' CHECK (estado IN ('PROGRAMADA', 'REPROGRAMADA', 'ATENDIDA', 'CANCELADA')),
  motivo_cancelacion TEXT,
  creado_en TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS atenciones (
  id SERIAL PRIMARY KEY,
  cita_id INT REFERENCES citas(id) ON DELETE SET NULL,
  paciente_id INT NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
  medico_id INT NOT NULL REFERENCES medicos(id) ON DELETE RESTRICT,
  fecha_atencion TIMESTAMP DEFAULT NOW(),
  motivo_consulta TEXT NOT NULL,
  diagnostico TEXT NOT NULL,
  tratamiento TEXT
);

CREATE TABLE IF NOT EXISTS observaciones_prueba (
  id SERIAL PRIMARY KEY,
  atencion_id INT NOT NULL REFERENCES atenciones(id) ON DELETE CASCADE,
  tipo_prueba VARCHAR(100) NOT NULL,
  resultado_observacion TEXT NOT NULL,
  archivo_url TEXT,
  archivo_nombre VARCHAR(200),
  creado_en TIMESTAMP DEFAULT NOW()
);

-- Indices para rendimiento (RNF-06)
CREATE INDEX IF NOT EXISTS idx_pacientes_dni ON pacientes(dni);
CREATE INDEX IF NOT EXISTS idx_pacientes_apellidos ON pacientes(apellidos);
CREATE INDEX IF NOT EXISTS idx_citas_fecha ON citas(fecha);
CREATE INDEX IF NOT EXISTS idx_citas_paciente ON citas(paciente_id);
CREATE INDEX IF NOT EXISTS idx_atenciones_paciente ON atenciones(paciente_id);

-- Datos semilla iniciales para pruebas inmediatas
INSERT INTO usuarios (username, password, nombre_completo, rol) VALUES
  ('admin', 'admin123', 'Administrador General', 'admin'),
  ('admision', 'admision123', 'Recepcion Admision', 'admision'),
  ('medico', 'medico123', 'Dr. Carlos Mendoza', 'medico')
ON CONFLICT (username) DO NOTHING;

INSERT INTO especialidades (nombre, descripcion) VALUES
  ('Medicina General', 'Atencion primaria y diagnostico general'),
  ('Pediatria', 'Atencion integral de ninos y adolescentes'),
  ('Ginecologia', 'Salud integral de la mujer'),
  ('Odontologia', 'Salud bucal y preventiva')
ON CONFLICT (nombre) DO NOTHING;

INSERT INTO medicos (cmp, nombres, apellidos, especialidad_id, telefono, disponible) VALUES
  ('CMP-10234', 'Carlos', 'Mendoza Rios', 1, '987654321', TRUE),
  ('CMP-20456', 'Lucia', 'Torres Paredes', 2, '987111222', TRUE),
  ('CMP-30789', 'Jorge', 'Salazar Vega', 3, '987333444', TRUE)
ON CONFLICT (cmp) DO NOTHING;

INSERT INTO pacientes (dni, nombres, apellidos, fecha_nacimiento, telefono, correo, direccion) VALUES
  ('71234567', 'Ana Maria', 'Quispe Huaman', '1995-04-12', '991234567', 'ana.quispe@correo.com', 'Av. Principal 120'),
  ('74567890', 'Luis Alberto', 'Ramos Castillo', '1988-09-25', '992345678', 'luis.ramos@correo.com', 'Jr. Libertad 450')
ON CONFLICT (dni) DO NOTHING;
