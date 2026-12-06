'use strict';
const http = require('node:http');
const {randomUUID} = require('node:crypto');
const site = 'https://xxxpourtoi.netlify.app';
const origin = process.env.CHAT_ORIGIN || site;
const messages = [];
const rate = new Map();
const MAX_BODY = 4096;
const ttl = 24*60*60*1000;
let total = 0, epoch = Date.now();
const app = http.createServer(async (req,res) => {
  const json=(status,value)=>{
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'"});
    res.end(JSON.stringify(value));
  };
  const path=(req.url||'').split('?')[0];
  if(req.method==='GET' && ['/','/api/health'].includes(path)) return json(200,{ok:true,service:'xxxtra-live-chat'});
  if(path!=='/api/chat') return json(404,{error:'Introuvable'});
  const now=Date.now();
  while(messages.length && messages[0].time < now-ttl) messages.shift();
  if(req.method==='GET') return json(200,messages);
  if(req.method!=='POST'){res.setHeader('Allow','GET, POST');return json(405,{error:'Méthode non permise'});}
  if(req.headers.origin!==origin) return json(403,{error:'Origine refusée'});
  if(!(req.headers['content-type']||'').toLowerCase().startsWith('application/json')) return json(415,{error:'JSON attendu'});
  if(Number(req.headers['content-length']||0)>MAX_BODY) return json(413,{error:'Message trop long'});
  try {
    const chunks=[]; let n=0;
    for await (const chunk of req) {
      n+=chunk.length;
      if(n>MAX_BODY) return json(413,{error:'Message trop long'});
      chunks.push(chunk);
    }
    const d=JSON.parse(Buffer.concat(chunks).toString());
    if(d?.adult!==true || typeof d.name!=='string' || typeof d.text!=='string') return json(400,{error:'Champs invalides'});
    const name=d.name.trim(),text=d.text.trim();
    if(!name || name.length>40 || !text || text.length>500) return json(400,{error:'Champs invalides'});
    if(/[\u0000-\u0008\u000b-\u001f\u007f]/.test(name+text)) return json(400,{error:'Caractères non permis'});
    if(now-epoch>=60000){total=0;epoch=now;}
    const ip=(req.headers['x-forwarded-for']||req.socket.remoteAddress||'').split(',')[0].trim().slice(0,90);
    if(total>=65 || now-(rate.get(ip)||0)<1500){res.setHeader('Retry-After','2');return json(429,{error:'Attends avant de renvoyer.'});}
    if(rate.size>=500) rate.delete(rate.keys().next().value);
    rate.set(ip,now);total++;
    messages.push({id:randomUUID(),name,text,time:now});
    if(messages.length>100) messages.shift();
    return json(201,{ok:true});
  } catch { if(!res.headersSent) return json(400,{error:'Requête invalide'}); }
});
app.requestTimeout=15000;
app.headersTimeout=10000;
setInterval(()=>{const now=Date.now();for(const [k,t] of rate) if(now-t>60000) rate.delete(k);},60000).unref();
app.listen(process.env.PORT||3000,'0.0.0.0',()=>console.log('Chat ready'));
