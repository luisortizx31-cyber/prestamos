# Portal de clientes

Rama de revisión: no desplegar sin probar. Usa el mismo ingreso DNI/PIN existente. El Maestro crea, desactiva y restablece accesos desde Accesos. Los PIN nuevos se muestran una sola vez y no se guardan en Firestore. El endpoint verifica el token y la vinculación privada, y devuelve solo los campos de consulta necesarios. No habilita cobros ni modificaciones del cliente.

## Validación antes de producción
- Configurar FIREBASE_SERVICE_ACCOUNT_KEY en Vercel y el mismo VITE_AUTH_VIRTUAL_DOMAIN del frontend (si se personalizó).
- Desplegar firestore.rules junto con el frontend y API. La colección accesos_clientes queda denegada a SDK cliente por defecto.
- Probar dos clientes con préstamos distintos: cada uno solo ve los propios; comprobar que el cliente no puede cambiar su perfil ni usar el endpoint push.
- Probar crear cuenta, DNI duplicado, desactivar, reactivar y restablecer PIN. Verificar que el Maestro conserva su sesión.
- Verificar fechas de Perú, cuotas renovadas y estados de conciliación con casos reales de prueba. Los totales son sumas de cuotas, no un nuevo cálculo contable.
- Revisar reglas antiguas de comisionistas por separado: existen permisos de listado amplios y PIN de comisionista guardado en texto plano.
