// Makes the 45-second introduction video of the website from the running demo app.
//
//   1. Start the demo app (backend/start-local.ps1), then from frontend/:
//   2. node website/scripts/intro-video.mjs [http://localhost:4173]
//
// Writes website/public/screens/intro.webm and intro-poster.jpg. The screens show
// the made-up demo school; the video has captions and no sound.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://localhost:4173';
const here = path.dirname(fileURLToPath(import.meta.url));
const site = path.resolve(here, '..');
const out = path.join(site, 'public', 'screens');
const SECONDS = 45;
const FPS = 25;
const PHONE_NUMBER = '+91 91707 04141';

/** The video encoder that ships with Playwright. */
function ffmpeg() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH
    ?? (process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA, 'ms-playwright')
      : process.platform === 'darwin' ? path.join(homedir(), 'Library/Caches/ms-playwright') : path.join(homedir(), '.cache/ms-playwright'));
  for (const dir of readdirSync(root).filter((d) => d.startsWith('ffmpeg')).sort().reverse()) {
    for (const name of ['ffmpeg-win64.exe', 'ffmpeg-mac', 'ffmpeg-linux']) {
      const file = path.join(root, dir, name);
      if (existsSync(file)) return file;
    }
  }
  throw new Error('Playwright\'s ffmpeg was not found. Run: npx playwright install chromium');
}

/** Playwright's builds carry VP9 or the older VP8; use what is there. */
function codec(file) {
  const vp9 = spawnSync(file, ['-hide_banner', '-encoders']).stdout.toString().includes('libvpx-vp9');
  return vp9
    ? ['-c:v', 'libvpx-vp9', '-crf', '32', '-b:v', '0', '-deadline', 'good', '-cpu-used', '3']
    : ['-c:v', 'libvpx', '-b:v', '1400k', '-crf', '12', '-qmin', '4', '-qmax', '40', '-deadline', 'good'];
}

async function pictures(browser) {
  const shots = {};
  const signIn = async (identifier, phone) => {
    const context = await browser.newContext(phone
      ? { viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
      : { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 });
    // No "install this app" prompts in the pictures.
    await context.addInitScript(() => { for (const k of ['install', 'push', 'update']) localStorage.setItem(`vos.dismiss.${k}`, '1'); });
    const page = await context.newPage();
    await page.goto(`${base}/login`);
    await page.getByLabel('Email or mobile number').fill(identifier);
    await page.getByLabel('Password').fill('Demo@123');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    if (/^\d+$/.test(identifier)) await page.getByRole('button', { name: /Kashi/ }).click();
    await page.locator('.auth').waitFor({ state: 'detached' });
    return page;
  };
  const take = async (page, name, route) => {
    if (route) await page.goto(base + route, { waitUntil: 'networkidle' });
    await page.waitForTimeout(900);
    shots[name] = `data:image/jpeg;base64,${(await page.screenshot({ type: 'jpeg', quality: 92 })).toString('base64')}`;
  };
  const office = await signIn('admin@kvp.school');
  await take(office, 'dashboard', '/home');
  await take(office, 'payments', '/fees/payments');
  await take(office, 'exams', '/exams');
  const teacher = await signIn('teacher@kvp.school', true);
  await teacher.goto(`${base}/attendance`, { waitUntil: 'networkidle' });
  await teacher.getByText('Nursery-A').first().click();
  await teacher.locator('.roster-row').first().waitFor();
  await take(teacher, 'attendance');
  const parent = await signIn('9876500001', true);
  await take(parent, 'parentHome', '/home');
  await take(parent, 'parentFees', '/fees');
  await take(parent, 'circulars', '/circulars');
  return shots;
}

function page(shots) {
  const logo = `data:image/png;base64,${readFileSync(path.join(site, 'public', 'logo-vidyaos.png')).toString('base64')}`;
  const laptop = (name, style) => `<div class="laptop" style="${style}"><div class="bar"><i></i><i></i><i></i></div><img src="${shots[name]}"></div>`;
  const phone = (name, style) => `<div class="phone" style="${style}"><img src="${shots[name]}"></div>`;
  const words = (title, sub, style) => `<div class="words" style="${style}"><h2>${title}</h2><p>${sub}</p></div>`;
  // [start, end, contents]
  const scenes = [
    [0, 5, `<div class="centre"><img class="logo" src="${logo}"><h1>Run your whole school<br>from <em>one app</em></h1><p>On the office laptop and on every phone</p></div>`],
    [5, 13, words('The whole day at a glance', 'Attendance, collections and dues on one screen', 'left:80px;top:48px') + laptop('dashboard', 'left:200px;top:190px;width:880px')],
    [13, 20, words('Attendance in seconds', 'Teachers mark it on their phone,<br>even without internet', 'left:90px;top:260px;width:560px') + phone('attendance', 'left:800px;top:50px;height:620px')],
    [20, 27, words('Fees without the registers', 'Bills, receipts and dues, counter or online', 'left:80px;top:48px') + laptop('payments', 'left:200px;top:190px;width:880px')],
    [27, 34, words('Parents stay informed', 'Attendance, fees and payment<br>from their own phone', 'left:80px;top:270px;width:470px') + phone('parentHome', 'left:580px;top:50px;height:620px') + phone('parentFees', 'left:910px;top:90px;height:580px')],
    [34, 39, words('Circulars, exams, report cards', 'Notices reach every family; results are published in one step', 'left:80px;top:48px') + laptop('exams', 'left:90px;top:200px;width:760px') + phone('circulars', 'left:940px;top:170px;height:500px')],
    [39, 45, `<div class="centre"><img class="logo small" src="${logo}"><h1>See it with your own school</h1><div class="cta">Book your free demo</div><p><b>${PHONE_NUMBER}</b></p><p class="by">VidyaOS by Ethersoftex</p></div>`],
  ];
  return `<!doctype html><meta charset="utf-8"><style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { width: 1280px; height: 720px; overflow: hidden; font-family: 'Segoe UI', system-ui, Arial, sans-serif; color: #0b1b4d;
      background: radial-gradient(60% 70% at 0% 0%, #dbeafe 0, transparent 70%), radial-gradient(55% 70% at 100% 100%, #ede9fe 0, transparent 70%), #f7f8ff; }
    .scene { position: absolute; inset: 0; }
    .centre { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 22px; }
    h1 { font-size: 66px; line-height: 1.12; font-weight: 800; letter-spacing: -1px; }
    h1 em { font-style: normal; background: linear-gradient(90deg, #2d5bff, #7c3aed); -webkit-background-clip: text; color: transparent; }
    .centre p { font-size: 28px; color: #475569; }
    .logo { height: 150px; } .logo.small { height: 105px; }
    .cta { font-size: 32px; font-weight: 700; color: #fff; padding: 18px 44px; border-radius: 999px; background: linear-gradient(90deg, #2d5bff, #7c3aed); }
    .by { font-size: 20px !important; }
    .words { position: absolute; } .words h2 { font-size: 44px; font-weight: 800; letter-spacing: -.5px; } .words p { margin-top: 10px; font-size: 24px; line-height: 1.4; color: #475569; }
    .laptop { position: absolute; border-radius: 16px; overflow: hidden; background: #fff; box-shadow: 0 30px 70px -20px rgba(11,27,77,.45); transform-origin: 50% 30%; }
    .laptop .bar { height: 30px; background: #eef0f6; display: flex; gap: 7px; align-items: center; padding-left: 14px; }
    .laptop .bar i { width: 10px; height: 10px; border-radius: 50%; background: #c7ccda; }
    .laptop img { display: block; width: 100%; }
    .phone { position: absolute; border: 10px solid #101828; border-radius: 40px; overflow: hidden; background: #101828; box-shadow: 0 30px 70px -20px rgba(11,27,77,.5); transform-origin: 50% 50%; }
    .phone img { display: block; height: 100%; border-radius: 30px; }
    .note { position: absolute; left: 16px; bottom: 18px; z-index: 5; font-size: 14px; color: #475569; background: rgba(255,255,255,.94); padding: 4px 12px; border-radius: 999px; }
    .progress { position: absolute; left: 0; bottom: 0; height: 6px; background: linear-gradient(90deg, #2d5bff, #7c3aed); }
  </style>
  <body>${scenes.map(([, , html]) => `<section class="scene">${html}</section>`).join('')}<div class="note">Screens show a demo school with made-up data</div><div class="progress"></div>
  <script>
    const times = ${JSON.stringify(scenes.map(([a, b]) => [a, b]))};
    const clamp = (v) => Math.max(0, Math.min(1, v));
    const ease = (v) => 1 - Math.pow(1 - clamp(v), 3);
    window.at = (t) => {
      document.querySelectorAll('.scene').forEach((el, i) => {
        const [a, b] = times[i];
        const last = i === times.length - 1;
        const seen = t >= a && (t < b || last);
        el.style.display = seen ? '' : 'none';
        if (!seen) return;
        // The first frame is also the picture shown before play, so it starts fully visible.
        const into = i === 0 ? 1 : ease((t - a) / 0.6);
        el.style.opacity = into * (last ? 1 : clamp((b - t) / 0.4));
        el.querySelectorAll('.words, .centre > *').forEach((w, n) => {
          const k = i === 0 ? 1 : ease((t - a - 0.12 * n) / 0.7);
          w.style.transform = 'translateY(' + (1 - k) * 26 + 'px)';
          w.style.opacity = k;
        });
        const zoom = 1 + 0.045 * clamp((t - a) / (b - a));
        el.querySelectorAll('.laptop, .phone').forEach((d, n) => {
          const k = ease((t - a - 0.2 - 0.15 * n) / 0.9);
          d.style.transform = 'translateY(' + (1 - k) * 60 + 'px) scale(' + zoom + ')';
          d.style.opacity = k;
        });
      });
      document.querySelector('.note').style.display = t >= times[1][0] && t < times[times.length - 1][0] ? '' : 'none';
      document.querySelector('.progress').style.width = (100 * t / ${SECONDS}) + '%';
    };
  </script>`;
}

const browser = await chromium.launch();
try {
  const shots = await pictures(browser);
  const stage = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await stage.setContent(page(shots), { waitUntil: 'load' });
  await stage.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));

  await stage.evaluate(() => window.at(0));
  writeFileSync(path.join(out, 'intro-poster.jpg'), await stage.screenshot({ type: 'jpeg', quality: 88 }));

  const target = path.join(out, 'intro.webm');
  const encoder = spawn(ffmpeg(), ['-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', 'pipe:0',
    '-y', '-an', ...codec(ffmpeg()), target], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((resolve, reject) => encoder.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg stopped with ${code}`)))));
  for (let frame = 0; frame < SECONDS * FPS; frame++) {
    await stage.evaluate((t) => window.at(t), frame / FPS);
    const picture = await stage.screenshot({ type: 'jpeg', quality: 90 });
    if (!encoder.stdin.write(picture)) await new Promise((resolve) => encoder.stdin.once('drain', resolve));
    if (frame % 250 === 0) console.log(`frame ${frame} of ${SECONDS * FPS}`);
  }
  encoder.stdin.end();
  await done;
  console.log(`wrote ${target}`);
} finally {
  await browser.close();
}
