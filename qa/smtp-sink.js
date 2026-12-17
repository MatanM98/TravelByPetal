// Minimal SMTP sink: stores every received email as JSON in ./mail
const { SMTPServer } = require('smtp-server');
const { simpleParser } = require('mailparser');
const fs = require('fs'); const path = require('path');
const dir = path.join(__dirname, 'mail');
const server = new SMTPServer({
  authOptional: true, disabledCommands: ['STARTTLS'],
  onAuth(auth, session, cb) { cb(null, { user: auth.username || 'x' }); },
  onData(stream, session, cb) {
    simpleParser(stream).then(m => {
      const rec = { to: m.to && m.to.text, subject: m.subject, text: m.text, html: m.html, date: new Date().toISOString() };
      fs.writeFileSync(path.join(dir, Date.now() + '-' + Math.random().toString(36).slice(2) + '.json'), JSON.stringify(rec, null, 2));
      cb();
    }).catch(cb);
  },
});
server.listen(2525, '127.0.0.1', () => console.log('SMTP sink on 2525'));
