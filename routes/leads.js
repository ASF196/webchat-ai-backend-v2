// routes/leads.js
// PUBLIC — the chat widget posts a visitor's name + phone here when they
// choose to leave their details. One lead per visitor per bot (re-submitting
// updates it instead of piling up duplicates).

const express = require('express');
const rateLimit = require('express-rate-limit');
const { db, nowStamp } = require('../db');
const router = express.Router();

const limiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please try again later.' },
});

const SOURCES = ['soft', 'gate', 'handoff'];
const clip = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);

router.post('/lead', limiter, async (req, res) => {
  try {
    const { token, visitorId, name, phone, country, pageUrl, firstQuestion, source, website } = req.body || {};

    // Honeypot: real visitors never see or fill this field.
    if (website) return res.json({ ok: true });

    if (typeof token !== 'string' || !token || token.length > 100) return res.status(400).json({ error: 'Invalid request' });
    const cleanName = clip(name, 80);
    const cleanPhone = clip(phone, 25);
    const digits = cleanPhone.replace(/[^0-9]/g, '');
    if (cleanName.length < 2) return res.status(400).json({ error: 'Please enter your name.' });
    if (!/^[0-9+() .-]+$/.test(cleanPhone) || digits.length < 7 || digits.length > 15) {
      return res.status(400).json({ error: 'Please enter a valid phone number.' });
    }

    const botDoc = await db.collection('bots').doc(token).get();
    if (!botDoc.exists || botDoc.data().is_active === false) return res.status(404).json({ error: 'Not found' });
    const bot = botDoc.data();

    const vid = clip(visitorId, 80).replace(/[^A-Za-z0-9_-]/g, '');
    const docId = vid ? `${token}_${vid}` : null;
    const data = {
      bot_token: token,
      client_id: bot.client_id || null,
      visitor_id: vid || null,
      name: cleanName,
      phone: cleanPhone,
      country: clip(country, 60) || null,
      page_url: clip(pageUrl, 300),
      first_question: clip(firstQuestion, 300),
      source: SOURCES.includes(source) ? source : 'soft',
      created_at: nowStamp(),
      contacted: false,
    };
    if (docId) await db.collection('leads').doc(docId).set(data, { merge: true });
    else await db.collection('leads').add(data);
    res.json({ ok: true });
  } catch (err) {
    console.error('Lead route error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
