require('dotenv').config();
const express = require('express');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { createClient } = require('@supabase/supabase-js');

const app = express();
const PORT = process.env.PORT || 3000;

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.warn('ADVERTENCIA: Configura SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en tus variables de entorno.');
}

const supabase = createClient(supabaseUrl || 'https://placeholder.supabase.co', supabaseKey || 'placeholder');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Sesiones en memoria con expiracion por inactividad de 15 minutos (RNF-01)
const sessions = new Map();
const SESSION_TIMEOUT_MS = 15 * 60 * 1000;

function isLocalRequest(req) {
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
}

function getTemporaryUsers() {
  return [
    { username: process.env.TEMP_ADMIN_USERNAME, password: process.env.TEMP_ADMIN_PASSWORD, nombre: 'Administrador temporal', rol: 'admin' },
    { username: process.env.TEMP_ADMISION_USERNAME, password: process.env.TEMP_ADMISION_PASSWORD, nombre: 'Admisión temporal', rol: 'admision' },
    { username: process.env.TEMP_MEDICO_USERNAME, password: process.env.TEMP_MEDICO_PASSWORD, nombre: 'Médico temporal', rol: 'medico' }
  ].filter(user => user.username && user.password);
}

function authMiddleware(rolesPermitidos = []) {
  return (req, res, next) => {
    const token = req.headers['x-auth-token'];
    if (!token || !sessions.has(token)) {
      return res.status(401).json({ error: 'Acceso no autorizado. Inicie sesion.' });
    }
    const session = sessions.get(token);
    if (Date.now() - session.lastActivity > SESSION_TIMEOUT_MS) {
      sessions.delete(token);
      return res.status(401).json({ error: 'Sesion expirada por inactividad (15 min).' });
    }
    session.lastActivity = Date.now();
    if (rolesPermitidos.length > 0 && !rolesPermitidos.includes(session.user.rol)) {
      return res.status(403).json({ error: 'Su rol no tiene permisos para esta accion.' });
    }
    req.user = session.user;
    next();
  };
}

// Salud del servicio (Disponibilidad / Monitoreo)
app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', service: 'Centro de Salud San Gabriel Cloud', timestamp: new Date().toISOString() });
});

app.get('/api/temporary-users', (req, res) => {
  if ((!supabaseUrl || !supabaseKey) && process.env.TEMP_USERS_AUTOFILL === 'true' && isLocalRequest(req)) {
    return res.json(getTemporaryUsers().map(({ username, password, nombre, rol }) => ({ username, password, nombre, rol })));
  }
  res.json([]);
});

// RF-15: Autenticacion multiarea
app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Ingrese usuario y contrasena.' });

  const temporaryUser = getTemporaryUsers().find(user =>
    user.username && user.password && username.trim() === user.username && password.trim() === user.password
  );
  if ((!supabaseUrl || !supabaseKey) && temporaryUser && isLocalRequest(req)) {
    const user = {
      id: `temporary-${temporaryUser.rol}`,
      username: temporaryUser.username,
      nombre_completo: `${temporaryUser.nombre} (local)`,
      rol: temporaryUser.rol,
      activo: true
    };
    const token = crypto.randomBytes(24).toString('hex');
    sessions.set(token, { user, lastActivity: Date.now() });
    return res.json({ token, user, temporary: true });
  }

  const { data, error } = await supabase
    .from('usuarios')
    .select('id, username, nombre_completo, rol, activo')
    .eq('username', username.trim())
    .eq('password', password.trim())
    .eq('activo', true)
    .single();

  if (error || !data) {
    return res.status(401).json({ error: 'Credenciales invalidas o usuario inactivo.' });
  }

  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, { user: data, lastActivity: Date.now() });
  res.json({ token, user: data });
});

app.post('/api/logout', (req, res) => {
  const token = req.headers['x-auth-token'];
  if (token) sessions.delete(token);
  res.json({ message: 'Sesion cerrada correctamente.' });
});

// RF-01: Registrar paciente evitando duplicados
app.post('/api/pacientes', authMiddleware(['admin', 'admision']), async (req, res) => {
  const { dni, nombres, apellidos, fecha_nacimiento, telefono, correo, direccion } = req.body;
  if (!dni || !nombres || !apellidos) {
    return res.status(400).json({ error: 'DNI, nombres y apellidos son obligatorios.' });
  }

  const { data: existe } = await supabase.from('pacientes').select('id').eq('dni', dni.trim()).maybeSingle();
  if (existe) {
    return res.status(409).json({ error: 'Ya existe un paciente registrado con ese DNI.' });
  }

  const { data, error } = await supabase
    .from('pacientes')
    .insert([{
      dni: dni.trim(),
      nombres: nombres.trim(),
      apellidos: apellidos.trim(),
      fecha_nacimiento: fecha_nacimiento || null,
      telefono: telefono || null,
      correo: correo || null,
      direccion: direccion || null
    }])
    .select()
    .single();

  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

// RF-02 & RF-10: Consultar pacientes y su historial clinico
app.get('/api/pacientes', authMiddleware(['admin', 'admision', 'medico']), async (req, res) => {
  const q = (req.query.q || '').trim();
  let query = supabase.from('pacientes').select('*').order('id', { ascending: false });
  if (q) {
    query = query.or(`dni.ilike.%${q}%,nombres.ilike.%${q}%,apellidos.ilike.%${q}%`);
  }
  const { data, error } = await query;
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

app.get('/api/pacientes/:id/detalle', authMiddleware(['admin', 'admision', 'medico']), async (req, res) => {
  const pacienteId = req.params.id;
  const { data: paciente, error: errPac } = await supabase.from('pacientes').select('*').eq('id', pacienteId).single();
  if (errPac || !paciente) return res.status(404).json({ error: 'Paciente no encontrado.' });

  const { data: citas } = await supabase
    .from('citas')
    .select('*, medicos(nombres, apellidos), especialidades(nombre)')
    .eq('paciente_id', pacienteId)
    .order('fecha', { ascending: false });

  const { data: atenciones } = await supabase
    .from('atenciones')
    .select('*, medicos(nombres, apellidos), observaciones_prueba(*)')
    .eq('paciente_id', pacienteId)
    .order('fecha_atencion', { ascending: false });

  res.json({ paciente, citas: citas || [], atenciones: atenciones || [] });
});

// RF-03: Actualizar datos personales y contacto de paciente
app.put('/api/pacientes/:id', authMiddleware(['admin', 'admision']), async (req, res) => {
  const { nombres, apellidos, fecha_nacimiento, telefono, correo, direccion } = req.body;
  const { data, error } = await supabase
    .from('pacientes')
    .update({
      nombres,
      apellidos,
      fecha_nacimiento: fecha_nacimiento || null,
      telefono,
      correo,
      direccion,
      actualizado_en: new Date().toISOString()
    })
    .eq('id', req.params.id)
    .select()
    .single();

  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// RF-11 & RF-12: Gestionar medicos y especialidades
app.get('/api/especialidades', authMiddleware(['admin', 'admision', 'medico']), async (req, res) => {
  const { data, error } = await supabase.from('especialidades').select('*').order('nombre');
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

app.post('/api/especialidades', authMiddleware(['admin']), async (req, res) => {
  const { nombre, descripcion } = req.body;
  if (!nombre) return res.status(400).json({ error: 'Nombre de especialidad obligatorio.' });
  const { data, error } = await supabase.from('especialidades').insert([{ nombre: nombre.trim(), descripcion }]).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

app.get('/api/medicos', authMiddleware(['admin', 'admision', 'medico']), async (req, res) => {
  const { data, error } = await supabase
    .from('medicos')
    .select('*, especialidades(nombre)')
    .order('apellidos');
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

app.post('/api/medicos', authMiddleware(['admin']), async (req, res) => {
  const { cmp, nombres, apellidos, especialidad_id, telefono, disponible } = req.body;
  if (!cmp || !nombres || !apellidos || !especialidad_id) {
    return res.status(400).json({ error: 'CMP, nombres, apellidos y especialidad son obligatorios.' });
  }
  const { data, error } = await supabase
    .from('medicos')
    .insert([{ cmp: cmp.trim(), nombres: nombres.trim(), apellidos: apellidos.trim(), especialidad_id, telefono, disponible: disponible !== false }])
    .select()
    .single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

app.put('/api/medicos/:id', authMiddleware(['admin']), async (req, res) => {
  const { nombres, apellidos, especialidad_id, telefono, disponible } = req.body;
  const { data, error } = await supabase
    .from('medicos')
    .update({ nombres, apellidos, especialidad_id, telefono, disponible })
    .eq('id', req.params.id)
    .select()
    .single();
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// RF-04: Registrar cita medica verificando disponibilidad
app.post('/api/citas', authMiddleware(['admin', 'admision']), async (req, res) => {
  const { paciente_id, medico_id, especialidad_id, fecha, hora } = req.body;
  if (!paciente_id || !medico_id || !especialidad_id || !fecha || !hora) {
    return res.status(400).json({ error: 'Todos los campos de la cita son obligatorios.' });
  }

  const { data: choque } = await supabase
    .from('citas')
    .select('id')
    .eq('medico_id', medico_id)
    .eq('fecha', fecha)
    .eq('hora', hora)
    .neq('estado', 'CANCELADA')
    .maybeSingle();

  if (choque) {
    return res.status(409).json({ error: 'El profesional ya tiene una cita asignada en esa fecha y hora.' });
  }

  const { data, error } = await supabase
    .from('citas')
    .insert([{ paciente_id, medico_id, especialidad_id, fecha, hora, estado: 'PROGRAMADA' }])
    .select()
    .single();

  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

// RF-05: Consultar citas con filtros
app.get('/api/citas', authMiddleware(['admin', 'admision', 'medico']), async (req, res) => {
  const { fecha, estado, paciente_id, medico_id } = req.query;
  let query = supabase
    .from('citas')
    .select('*, pacientes(dni, nombres, apellidos), medicos(nombres, apellidos), especialidades(nombre)')
    .order('fecha', { ascending: false })
    .order('hora', { ascending: true });

  if (fecha) query = query.eq('fecha', fecha);
  if (estado) query = query.eq('estado', estado);
  if (paciente_id) query = query.eq('paciente_id', paciente_id);
  if (medico_id) query = query.eq('medico_id', medico_id);

  const { data, error } = await query;
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// RF-06: Reprogramar cita
app.put('/api/citas/:id/reprogramar', authMiddleware(['admin', 'admision']), async (req, res) => {
  const { fecha, hora, medico_id } = req.body;
  if (!fecha || !hora) return res.status(400).json({ error: 'Nueva fecha y hora son obligatorias.' });

  const { data: citaActual } = await supabase.from('citas').select('*').eq('id', req.params.id).single();
  if (!citaActual) return res.status(404).json({ error: 'Cita no encontrada.' });

  const medId = medico_id || citaActual.medico_id;
  const { data: choque } = await supabase
    .from('citas')
    .select('id')
    .eq('medico_id', medId)
    .eq('fecha', fecha)
    .eq('hora', hora)
    .neq('estado', 'CANCELADA')
    .neq('id', req.params.id)
    .maybeSingle();

  if (choque) {
    return res.status(409).json({ error: 'Horario no disponible para ese profesional.' });
  }

  const { data, error } = await supabase
    .from('citas')
    .update({ fecha, hora, medico_id: medId, estado: 'REPROGRAMADA' })
    .eq('id', req.params.id)
    .select()
    .single();

  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// RF-07: Cancelar cita
app.put('/api/citas/:id/cancelar', authMiddleware(['admin', 'admision']), async (req, res) => {
  const { motivo_cancelacion } = req.body;
  if (!motivo_cancelacion) return res.status(400).json({ error: 'Debe indicar el motivo de cancelacion.' });

  const { data, error } = await supabase
    .from('citas')
    .update({ estado: 'CANCELADA', motivo_cancelacion })
    .eq('id', req.params.id)
    .select()
    .single();

  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// RF-08: Registrar atencion medica
app.post('/api/atenciones', authMiddleware(['admin', 'medico']), async (req, res) => {
  const { cita_id, paciente_id, medico_id, motivo_consulta, diagnostico, tratamiento } = req.body;
  if (!paciente_id || !medico_id || !motivo_consulta || !diagnostico) {
    return res.status(400).json({ error: 'Paciente, medico, motivo de consulta y diagnostico son obligatorios.' });
  }

  const { data, error } = await supabase
    .from('atenciones')
    .insert([{ cita_id: cita_id || null, paciente_id, medico_id, motivo_consulta, diagnostico, tratamiento }])
    .select()
    .single();

  if (error) return res.status(500).json({ error: error.message });

  if (cita_id) {
    await supabase.from('citas').update({ estado: 'ATENDIDA' }).eq('id', cita_id);
  }

  res.status(201).json(data);
});

app.get('/api/atenciones', authMiddleware(['admin', 'medico', 'admision']), async (req, res) => {
  const { data, error } = await supabase
    .from('atenciones')
    .select('*, pacientes(dni, nombres, apellidos), medicos(nombres, apellidos), observaciones_prueba(*)')
    .order('fecha_atencion', { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// RF-09, RF-13 & RF-14: Registrar observacion de prueba con subida opcional a Supabase Storage
app.post('/api/observaciones', authMiddleware(['admin', 'medico']), upload.single('archivo'), async (req, res) => {
  const { atencion_id, tipo_prueba, resultado_observacion } = req.body;
  if (!atencion_id || !tipo_prueba || !resultado_observacion) {
    return res.status(400).json({ error: 'Atencion, tipo de prueba y resultado son obligatorios.' });
  }

  let archivo_url = null;
  let archivo_nombre = null;

  if (req.file) {
    const fileName = `obs_${Date.now()}_${req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const { error: uploadErr } = await supabase.storage
      .from('documentos-medicos')
      .upload(fileName, req.file.buffer, { contentType: req.file.mimetype, upsert: true });

    if (uploadErr) {
      return res.status(500).json({ error: 'Error subiendo archivo a Supabase Storage: ' + uploadErr.message });
    }
    const { data: pubUrl } = supabase.storage.from('documentos-medicos').getPublicUrl(fileName);
    archivo_url = pubUrl.publicUrl;
    archivo_nombre = fileName;
  }

  const { data, error } = await supabase
    .from('observaciones_prueba')
    .insert([{ atencion_id, tipo_prueba, resultado_observacion, archivo_url, archivo_nombre }])
    .select()
    .single();

  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

// RF-13, RF-14 & RF-16: Generar respaldo en Supabase Storage y listar/recuperar respaldos
app.post('/api/respaldos/generar', authMiddleware(['admin']), async (req, res) => {
  const tablas = ['especialidades', 'medicos', 'pacientes', 'citas', 'atenciones', 'observaciones_prueba'];
  const backupData = { generado_en: new Date().toISOString(), sistema: 'Centro de Salud San Gabriel', datos: {} };

  for (const tabla of tablas) {
    const { data, error } = await supabase.from(tabla).select('*').order('id');
    if (error) return res.status(500).json({ error: `Error leyendo ${tabla}: ${error.message}` });
    backupData.datos[tabla] = data || [];
  }

  const fileName = `respaldo_sangabriel_${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  const buffer = Buffer.from(JSON.stringify(backupData, null, 2), 'utf-8');

  const { error: upErr } = await supabase.storage
    .from('respaldos-sistema')
    .upload(fileName, buffer, { contentType: 'application/json', upsert: true });

  if (upErr) return res.status(500).json({ error: 'Error guardando respaldo en cloud: ' + upErr.message });

  res.json({ message: 'Respaldo almacenado exitosamente en Supabase Storage.', archivo: fileName, resumen: Object.fromEntries(tablas.map(t => [t, backupData.datos[t].length])) });
});

app.get('/api/respaldos', authMiddleware(['admin']), async (req, res) => {
  const { data, error } = await supabase.storage.from('respaldos-sistema').list('', { sortBy: { column: 'created_at', order: 'desc' } });
  if (error) return res.status(500).json({ error: error.message });
  res.json(data || []);
});

app.post('/api/respaldos/restaurar', authMiddleware(['admin']), async (req, res) => {
  const { archivo } = req.body;
  if (!archivo) return res.status(400).json({ error: 'Seleccione un archivo de respaldo.' });

  const { data: fileBlob, error: dlErr } = await supabase.storage.from('respaldos-sistema').download(archivo);
  if (dlErr) return res.status(500).json({ error: 'No se pudo descargar el respaldo: ' + dlErr.message });

  const text = await fileBlob.text();
  const parsed = JSON.parse(text);
  const orden = ['especialidades', 'medicos', 'pacientes', 'citas', 'atenciones', 'observaciones_prueba'];

  for (const tabla of orden) {
    const registros = parsed.datos?.[tabla] || [];
    if (registros.length > 0) {
      const { error } = await supabase.from(tabla).upsert(registros, { onConflict: 'id' });
      if (error) return res.status(500).json({ error: `Error restaurando ${tabla}: ${error.message}` });
    }
  }

  res.json({ message: `Datos restaurados correctamente desde ${archivo}.` });
});

app.listen(PORT, () => {
  console.log(`Servidor Centro de Salud San Gabriel ejecutandose en puerto ${PORT}`);
});
