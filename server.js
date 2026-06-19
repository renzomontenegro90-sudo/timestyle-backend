// ═══════════════════════════════════════════════════════════
// TIMESTYLE — BACKEND DE PAGOS CON MERCADO PAGO
// ═══════════════════════════════════════════════════════════
// Este servidor hace 3 cosas:
// 1. Recibe pedidos de compra desde tu página web (front-end)
// 2. Genera el link de pago de Mercado Pago (preferencia)
// 3. Recibe el aviso automático cuando el cliente paga (webhook)
//    y ahí podés mandar mail, guardar la venta, etc.
// ═══════════════════════════════════════════════════════════

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { MercadoPagoConfig, Preference, Payment } = require('mercadopago');

const app = express();
app.use(cors());
app.use(express.json());

// ── Configuración de Mercado Pago ──
const client = new MercadoPagoConfig({
  accessToken: process.env.MP_ACCESS_TOKEN,
});

const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5500';
const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:3000';

// ═══════════════════════════════════════════════════════════
// "BASE DE DATOS" simple en memoria (para empezar).
// Cuando quieras algo más serio, esto se reemplaza por una
// base de datos real (ej: Google Sheets, Airtable, o Postgres).
// ═══════════════════════════════════════════════════════════
const ventas = [];

// ═══════════════════════════════════════════════════════════
// RUTA 1: Crear una preferencia de pago
// El front-end llama acá cuando el cliente aprieta "Comprar"
// ═══════════════════════════════════════════════════════════
app.post('/crear-pago', async (req, res) => {
  try {
    const { nombre, precio, talle, color, cantidad } = req.body;

    if (!nombre || !precio) {
      return res.status(400).json({ error: 'Faltan datos del producto' });
    }

    const preference = new Preference(client);

    const result = await preference.create({
      body: {
        items: [
          {
            title: `${nombre}${talle ? ' — Talle: ' + talle : ''}${color ? ' — Color: ' + color : ''}`,
            quantity: cantidad || 1,
            unit_price: Number(precio),
            currency_id: 'ARS',
          },
        ],
        back_urls: {
          success: `${FRONTEND_URL}/gracias.html`,
          failure: `${FRONTEND_URL}/error-pago.html`,
          pending: `${FRONTEND_URL}/pago-pendiente.html`,
        },
        auto_return: 'approved',
        notification_url: `${BACKEND_URL}/webhook-mp`,
      },
    });

    // Guardamos un registro de "pendiente" para tener trazabilidad
    ventas.push({
      preference_id: result.id,
      nombre,
      precio,
      talle,
      color,
      cantidad: cantidad || 1,
      estado: 'pendiente',
      fecha: new Date().toISOString(),
    });

    // Le devolvemos al front-end el link de pago
    res.json({
      init_point: result.init_point, // link de pago en producción
      preference_id: result.id,
    });
  } catch (error) {
    console.error('Error creando preferencia:', error);
    res.status(500).json({ error: 'No se pudo generar el link de pago' });
  }
});

// ═══════════════════════════════════════════════════════════
// RUTA 2: Webhook — Mercado Pago avisa acá automáticamente
// cuando un pago cambia de estado (aprobado, rechazado, etc.)
// ═══════════════════════════════════════════════════════════
app.post('/webhook-mp', async (req, res) => {
  try {
    const { type, data } = req.body;

    // Respondemos rápido a MP (esto es importante, sino reintenta)
    res.sendStatus(200);

    if (type === 'payment') {
      const payment = new Payment(client);
      const paymentInfo = await payment.get({ id: data.id });

      const estado = paymentInfo.status; // approved, rejected, pending, etc.
      const monto = paymentInfo.transaction_amount;
      const descripcion = paymentInfo.description;
      const emailComprador = paymentInfo.payer?.email;

      console.log('═══════════════════════════════════');
      console.log('💰 PAGO RECIBIDO');
      console.log('Estado:', estado);
      console.log('Monto:', monto);
      console.log('Producto:', descripcion);
      console.log('Email comprador:', emailComprador);
      console.log('═══════════════════════════════════');

      if (estado === 'approved') {
        // ─────────────────────────────────────────────
        // ACÁ es donde se automatiza todo lo que necesites:
        // - Mandar mail de confirmación al cliente
        // - Avisarte a vos por WhatsApp/Telegram/Email
        // - Guardar la venta en una planilla
        // - Descontar stock
        // ─────────────────────────────────────────────

        // Por ahora lo guardamos en memoria y lo logueamos.
        ventas.push({
          payment_id: data.id,
          producto: descripcion,
          monto,
          email: emailComprador,
          estado: 'pagado',
          fecha: new Date().toISOString(),
        });

        // 👉 Acá podrías agregar, por ejemplo, el envío de un
        // email con un servicio como Resend, SendGrid, etc.
        // O un mensaje a un grupo de WhatsApp con una API externa.
      }
    }
  } catch (error) {
    console.error('Error procesando webhook:', error);
  }
});

// ═══════════════════════════════════════════════════════════
// RUTA 3: Ver las ventas registradas (para vos, no para clientes)
// Protegida con una clave simple para que no la vea cualquiera
// ═══════════════════════════════════════════════════════════
app.get('/ventas', (req, res) => {
  const clave = req.query.clave;
  if (clave !== 'timestyle2026') {
    return res.status(401).json({ error: 'No autorizado' });
  }
  res.json(ventas);
});

// Ruta de salud, para chequear que el server está vivo
app.get('/', (req, res) => {
  res.send('✅ Backend de TimeStyle funcionando correctamente.');
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🚀 Servidor corriendo en puerto ${PORT}`);
});
