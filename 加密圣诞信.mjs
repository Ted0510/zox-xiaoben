// 把圣诞信和录音用你们自己定的 6 位数密码加密（AES-256-GCM，密钥用 PBKDF2 跑 60 万次）
// 用法：在 ZØX小本 资料夹里运行  node 加密圣诞信.mjs   然后输入密码（打字不会显示）
// 读：xmas/信件原文.json（不上传）、audio/xmas.mp3（不上传）
// 写：xmas/letter.bin、xmas/voice.bin（加密后才上传）
import { webcrypto as C } from 'node:crypto';
import fs from 'node:fs';
import readline from 'node:readline';

const ITER = 600000;
const pin = process.env.XPIN || await new Promise(res => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  rl._writeToOutput = s => { if (s.includes('密码')) process.stdout.write(s); };
  rl.question('设定圣诞信的 6 位数密码：', a => { rl.close(); process.stdout.write('\n'); res(a.trim()); });
});
if (!/^\d{6}$/.test(pin)) { console.log('要 6 位数字'); process.exit(1); }

async function enc(bytes, out) {
  const salt = C.getRandomValues(new Uint8Array(16)), iv = C.getRandomValues(new Uint8Array(12));
  const base = await C.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  const key = await C.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const ct = new Uint8Array(await C.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
  fs.writeFileSync(out, Buffer.concat([salt, iv, ct]));
  console.log('✓', out, (ct.length / 1024 | 0) + 'KB');
}
const dir = process.env.XOUT || 'xmas';
fs.mkdirSync(dir, { recursive: true });
await enc(fs.readFileSync('xmas/信件原文.json'), dir + '/letter.bin');
await enc(fs.readFileSync('audio/xmas.mp3'), dir + '/voice.bin');
console.log('完成。');
