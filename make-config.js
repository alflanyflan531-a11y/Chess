// يكتب capacitor.config.json برابط السيرفر الخاص بك
const url = (process.argv[2] || '').trim().replace(/\/+$/, '');
if (!/^https?:\/\//.test(url)) { console.error('لازم رابط السيرفر يبدأ بـ https://'); process.exit(1); }
const cfg = {
  appId: 'com.purplechess.app',
  appName: 'Purple Chess',
  webDir: 'www',
  server: { url, cleartext: url.startsWith('http://'), androidScheme: url.startsWith('http://') ? 'http' : 'https' }
};
require('fs').writeFileSync(__dirname + '/capacitor.config.json', JSON.stringify(cfg, null, 2));
console.log('OK', cfg.server.url);
