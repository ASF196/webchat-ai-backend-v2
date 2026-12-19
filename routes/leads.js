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

// Same sanity rules as the chat widget, enforced again here because anyone can
// call this endpoint directly.
const RULES={'44':[9,10,'123578'],'1':[10,10,'23456789'],'61':[9,9,'23478'],'880':[8,10,'123456789'],'91':[10,10,'23456789'],'971':[8,9,'2345679'],'92':[9,10,'23456789'],'65':[8,8,'3689'],'64':[8,10,'234679'],'353':[7,9,'123456789'],'49':[7,12,'123456789'],'33':[9,9,'123456789'],'34':[9,9,'6789'],'39':[6,11,'0123456789'],'31':[9,9,'123456789'],'966':[8,9,'123456789'],'86':[10,11,'123456789'],'81':[9,10,'123456789'],'82':[9,10,'123456789'],'55':[10,11,'123456789'],'52':[10,10,'123456789'],'27':[9,9,'123456789'],'234':[8,10,'123456789'],'254':[9,9,'123456789'],'60':[8,10,'123456789'],'63':[10,10,'23456789']};
function isJunkNumber(n){
  var i,seen={},distinct=0;
  for(i=0;i<n.length;i++){if(!seen[n.charAt(i)]){seen[n.charAt(i)]=1;distinct++;}}
  if(distinct<(n.length>=8?4:3))return true;
  var up=1,down=1;
  for(i=1;i<n.length;i++){
    var diff=n.charCodeAt(i)-n.charCodeAt(i-1);
    up=diff===1?up+1:1;down=diff===-1?down+1:1;
    if(up>=7||down>=7)return true;
  }
  for(var p=1;p<=3;p++){
    if(n.length>=p*3){var ok=true;for(i=p;i<n.length;i++){if(n.charAt(i)!==n.charAt(i-p)){ok=false;break;}}if(ok)return true;}
  }
  return false;
}
function checkPhone(dial,n){
  var r=RULES[dial]||[6,12,'123456789'],bad='That does not look like a valid +'+dial+' number. Please check it.';
  if(!n)return 'Please enter your phone number.';
  if(n.length<r[0]||n.length>r[1])return 'Enter '+(r[0]===r[1]?r[0]:r[0]+' to '+r[1])+' digits for +'+dial+' (you entered '+n.length+').';
  if(r[2].indexOf(n.charAt(0))<0)return bad;
  if(dial==='1'&&'23456789'.indexOf(n.charAt(3))<0)return bad;
  if(dial==='880'&&n.charAt(0)==='1'&&(n.length!==10||'3456789'.indexOf(n.charAt(1))<0))return bad;
  if(isJunkNumber(n))return 'That does not look like a real phone number.';
  return '';
}
function checkNameBad(nm){
  var letters=0,digits=0,i,ch;
  for(i=0;i<nm.length;i++){ch=nm.charAt(i);var code=ch.charCodeAt(0);if(ch.toLowerCase()!==ch.toUpperCase()||(code>=1424&&!(code>=8192&&code<=11263)))letters++;else if(ch>='0'&&ch<='9')digits++;}
  var low=nm.toLowerCase();
  if(letters<2||digits>2||low.indexOf('http')>=0||low.indexOf('www')>=0||nm.indexOf('@')>=0)return 'Please enter your real name.';
  for(i=3;i<low.length;i++){if(low.charAt(i)===low.charAt(i-1)&&low.charAt(i)===low.charAt(i-2)&&low.charAt(i)===low.charAt(i-3))return 'Please enter your real name.';}
  return '';
}


const clip = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);

router.post('/lead', limiter, async (req, res) => {
  try {
    const { token, visitorId, name, phone, country, pageUrl, firstQuestion, source, website } = req.body || {};

    // Honeypot: real visitors never see or fill this field.
    if (website) return res.json({ ok: true });

    if (typeof token !== 'string' || !token || token.length > 100) return res.status(400).json({ error: 'Invalid request' });
    const cleanName = clip(name, 80);
    const nameErr = checkNameBad(cleanName);
    if (nameErr) return res.status(400).json({ error: nameErr });
    // The widget always sends "+<dial> <national number>", e.g. "+44 7911123456".
    const m = /^\+(\d{1,4}) (\d{6,14})$/.exec(clip(phone, 25));
    if (!m) return res.status(400).json({ error: 'Please enter a valid phone number.' });
    const phoneErr = checkPhone(m[1], m[2]);
    if (phoneErr) return res.status(400).json({ error: phoneErr });
    const cleanPhone = '+' + m[1] + ' ' + m[2];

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
