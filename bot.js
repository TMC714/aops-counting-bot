const { chromium } = require('playwright');

const USERNAME = process.env.AOPS_USERNAME;
const PASSWORD = process.env.AOPS_PASSWORD;
const THREAD_URL = process.env.AOPS_THREAD_URL;

const MAX_RUNTIME_MS = (5 * 60 + 50) * 60 * 1000;

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36'
  });
  const page = await context.newPage();

  page.on('console', msg => console.log('[BOT LOG]', msg.text()));

  console.log('1. Opening AoPS...');
  await page.goto('https://artofproblemsolving.com', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);

  console.log('2. Clicking Sign In...');
  const signInBtn = page.locator('.login-link, a:has-text("Sign In"), .aops-bar-login').first();
  if (await signInBtn.isVisible()) {
    await signInBtn.click();
    await page.waitForTimeout(1500);
  }

  console.log('3. Entering credentials...');
  await page.fill('input[name="username"]', USERNAME);
  await page.fill('input[name="password"]', PASSWORD);
  await page.click('button[type="submit"], input[type="submit"], .login-submit');
  await page.waitForTimeout(5000);

  console.log('4. Navigating to counting thread...');
  await page.goto(THREAD_URL, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);

  const modalBtn = page.locator('.aops-modal-btn.btn.btn-primary').first();
  if (await modalBtn.isVisible()) {
    await modalBtn.click();
    await page.waitForTimeout(1000);
  }

  console.log('5. Injecting Mango247 counting bot...');
  await page.evaluate(() => {
    var lastNumberFound = 0, isPaused = false, isPosting = false;
    const POST_INTERVAL_MS = 27000;

    const workerBlob = new Blob([`
      let intervalId = null;
      const timers = new Map();
      self.onmessage = function(e) {
        const { action, interval, id, delay } = e.data;
        if (action === 'start') {
          clearInterval(intervalId);
          intervalId = setInterval(() => self.postMessage({ type: 'tick' }), interval);
        } else if (action === 'stop') {
          clearInterval(intervalId);
          intervalId = null;
          timers.forEach(t => clearTimeout(t));
          timers.clear();
        } else if (action === 'timeout') {
          const t = setTimeout(() => {
            timers.delete(id);
            self.postMessage({ type: 'timeoutDone', id });
          }, delay);
          timers.set(id, t);
        }
      };
    `], { type: "application/javascript" });

    const timerWorker = new Worker(URL.createObjectURL(workerBlob));
    const pendingCallbacks = new Map();
    let nextTimerId = 1;

    function workerDelay(ms) {
      return new Promise(resolve => {
        let id = nextTimerId++;
        pendingCallbacks.set(id, resolve);
        timerWorker.postMessage({ action: "timeout", id, delay: ms });
      });
    }

    function getLatestPostNumber() {
      let maxNum = null;
      let nodes = document.querySelectorAll(".cmty-post-num, .cmty-post-top-right, .cmty-post-header");
      nodes.forEach(el => {
        let m = el.textContent.match(/#(\d+)/);
        if (m) {
          let n = parseInt(m[1], 10);
          if (maxNum === null || n > maxNum) maxNum = n;
        }
      });
      if (maxNum === null) {
        document.querySelectorAll(".cmty-post").forEach(el => {
          let m = el.textContent.match(/#(\d+)/);
          if (m) {
            let n = parseInt(m[1], 10);
            if (maxNum === null || n > maxNum) maxNum = n;
          }
        });
      }
      return maxNum;
    }

    async function mainLoop() {
      if (isPaused || isPosting) return;
      isPosting = true;

      let jumpBtns = document.querySelectorAll(".cmty-topic-jump-bottom");
      if (jumpBtns.length > 0) jumpBtns[jumpBtns.length - 1].click();
      await workerDelay(1500);

      let latest = getLatestPostNumber();
      let nextNum;
      if (latest !== null) {
        lastNumberFound = nextNum = latest + 1;
        console.log("Found post #" + latest + ", posting " + nextNum);
      } else {
        lastNumberFound = nextNum = lastNumberFound + 1;
        console.log("Could not find #post number. Fallback posting " + nextNum);
      }

      let replyBtn = document.querySelector(".cmty-topic-reply");
      let textarea = document.querySelector(".cmty-post-textarea");
      if (!textarea && replyBtn) replyBtn.click();
      await workerDelay(400);

      textarea = document.querySelector(".cmty-post-textarea");
      let submitBtn = document.querySelector(".cmty-submit-button");
      if (textarea && submitBtn && !submitBtn.disabled) {
        textarea.value = nextNum + "........";
        textarea.dispatchEvent(new Event("input", { bubbles: true }));
        submitBtn.click();
        console.log("Successfully submitted: " + nextNum);
      } else {
        console.log("Submit button disabled or textarea missing (check login/CAPTCHA).");
      }
      isPosting = false;
    }

    timerWorker.onmessage = function(e) {
      if (e.data.type === "tick" && !isPaused) {
        mainLoop();
      } else if (e.data.type === "timeoutDone") {
        let cb = pendingCallbacks.get(e.data.id);
        if (cb) {
          pendingCallbacks.delete(e.data.id);
          cb();
        }
      }
    };

    setInterval(() => {
      if (isPaused || isPosting) return;
      let btn = document.querySelector('.cmty-topic-jump-bottom.clickable[title="Jump to end of topic"]');
      if (btn) btn.click();
    }, 500);

    console.log("Counting bot active!");
    mainLoop();
    timerWorker.postMessage({ action: "start", interval: POST_INTERVAL_MS });
  });

  await new Promise(resolve => setTimeout(resolve, MAX_RUNTIME_MS));
  console.log('5h50m limit reached. Shutting down cleanly before next scheduled run.');
  await browser.close();
})();
