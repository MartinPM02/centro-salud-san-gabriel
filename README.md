# Sistema Cloud — Centro de Salud San Gabriel

Solucion web en la nube desarrollada con **Node.js + Express**, **Supabase (PostgreSQL + Storage)** y **Render (Web Service Gratuito)**.

## Pasos rapidos de despliegue ($0 USD)

1. **Supabase:**
   - Crea un proyecto gratuito en [supabase.com](https://supabase.com).
   - Ve a **SQL Editor** y ejecuta el contenido de `sql/schema.sql`.
   - Ve a **Storage** y crea dos buckets publicos: `documentos-medicos` y `respaldos-sistema`.
   - En **Project Settings -> API**, copia `Project URL` y `service_role` key.

2. **GitHub:**
   - Sube todos estos archivos a tu repositorio de GitHub.

3. **Render:**
   - Crea un nuevo **Web Service** gratuito conectado a tu repositorio de GitHub.
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Agrega las variables de entorno:
     - `SUPABASE_URL`
     - `SUPABASE_SERVICE_ROLE_KEY`

4. **Acceso de prueba:**
   - Administrador: `admin` / `admin123`
   - Admision: `admision` / `admision123`
   - Medico: `medico` / `medico123`
