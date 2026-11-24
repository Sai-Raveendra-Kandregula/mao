(function () {
  'use strict';

  const STORAGE_KEY = 'mao_server_url';
  const DEFAULT_PORT = '5173';

  const connectingView = document.getElementById('connecting-view');
  const setupView = document.getElementById('setup-view');
  const connectingUrlEl = document.getElementById('connecting-url');
  const serverInput = document.getElementById('server-url-input');
  const connectBtn = document.getElementById('connect-btn');
  const testBtn = document.getElementById('test-btn');
  const cancelBtn = document.getElementById('cancel-btn');
  const statusMsg = document.getElementById('status-msg');

  // Focusable elements for TV navigation
  const focusableSelectors = 'input, button';

  function showView(view) {
    connectingView.classList.remove('active');
    setupView.classList.remove('active');
    view.classList.add('active');

    // Auto focus first element in the view
    const firstFocusable = view.querySelector(focusableSelectors);
    if (firstFocusable) {
      setTimeout(() => firstFocusable.focus(), 50);
    }
  }

  function setStatus(text, type) {
    statusMsg.textContent = text || '';
    statusMsg.className = 'status-msg ' + (type || '');
  }

  function normalizeUrl(input) {
    let url = (input || '').trim();
    if (!url) return '';
    if (!/^https?:\/\//i.test(url)) {
      url = 'http://' + url;
    }
    // Remove trailing slashes
    return url.replace(/\/+$/, '');
  }

  async function checkServerHealth(url, timeoutMs = 4000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      // Check auth status endpoint or any server response
      const res = await fetch(url + '/api/auth/status', {
        method: 'GET',
        mode: 'cors',
        signal: controller.signal
      });
      clearTimeout(timer);
      // Any HTTP response (200, 401, 403, 404, etc.) proves the server is online and reachable
      return res.status > 0;
    } catch (err) {
      clearTimeout(timer);
      // Fallback: try /api/libraries in case running on older server endpoint
      try {
        const res2 = await fetch(url + '/api/libraries', { method: 'GET', mode: 'cors' });
        return res2.status > 0;
      } catch (_) {
        return false;
      }
    }
  }

  async function connectToServer(rawUrl) {
    const url = normalizeUrl(rawUrl);
    if (!url) {
      setStatus('Please enter a server address.', 'error');
      serverInput.focus();
      return;
    }

    setStatus('Connecting to ' + url + '...', 'info');
    connectingUrlEl.textContent = url;
    showView(connectingView);

    // Save to local storage for instant launch next time
    localStorage.setItem(STORAGE_KEY, url);

    // Test connectivity before navigating
    const isHealthy = await checkServerHealth(url, 3500);
    if (isHealthy) {
      // Add ?webos=1 parameter so web app can enable TV optimizations if needed
      const targetUrl = url + (url.includes('?') ? '&' : '?') + 'webos=1';
      window.location.replace(targetUrl);
    } else {
      showView(setupView);
      setStatus('Could not reach Mao server at ' + url + '. Verify the address, port, and that your server is running.', 'error');
      connectBtn.focus();
    }
  }

  async function handleTest() {
    const url = normalizeUrl(serverInput.value);
    if (!url) {
      setStatus('Please enter a server address to test.', 'error');
      serverInput.focus();
      return;
    }

    setStatus('Testing connection to ' + url + '...', 'info');
    testBtn.disabled = true;

    const ok = await checkServerHealth(url, 4000);
    testBtn.disabled = false;

    if (ok) {
      setStatus('Connection successful! Server is online and responding.', 'success');
    } else {
      setStatus('Connection failed. Make sure Mao server is running and accessible from this TV.', 'error');
    }
  }

  // Keyboard and Remote D-pad navigation
  function setupKeyHandlers() {
    document.addEventListener('keydown', function (e) {
      const keyCode = e.keyCode;

      // WebOS Back button (461), Escape (27), or standard Back
      if (keyCode === 461 || keyCode === 27) {
        e.preventDefault();
        if (connectingView.classList.contains('active')) {
          showView(setupView);
        } else {
          if (window.webOS && typeof window.webOS.platformBack === 'function') {
            window.webOS.platformBack();
          } else {
            window.close();
          }
        }
        return;
      }

      // Red color button (403): reset saved server address
      if (keyCode === 403) {
        localStorage.removeItem(STORAGE_KEY);
        setStatus('Saved server address cleared.', 'info');
        showView(setupView);
        serverInput.focus();
        return;
      }

      // D-Pad Arrow Navigation on Setup Card
      if (setupView.classList.contains('active')) {
        const active = document.activeElement;

        if (active === serverInput) {
          if (keyCode === 40 || e.key === 'ArrowDown') {
            e.preventDefault();
            connectBtn.focus();
          }
        } else if (active === connectBtn) {
          if (keyCode === 38 || e.key === 'ArrowUp') {
            e.preventDefault();
            serverInput.focus();
          } else if (keyCode === 39 || e.key === 'ArrowRight') {
            e.preventDefault();
            testBtn.focus();
          }
        } else if (active === testBtn) {
          if (keyCode === 38 || e.key === 'ArrowUp') {
            e.preventDefault();
            serverInput.focus();
          } else if (keyCode === 37 || e.key === 'ArrowLeft') {
            e.preventDefault();
            connectBtn.focus();
          }
        }
      }

      // Enter key (13) on input: trigger connect
      if (keyCode === 13 && document.activeElement === serverInput) {
        e.preventDefault();
        connectToServer(serverInput.value);
        return;
      }
    });
  }

  function init() {
    setupKeyHandlers();

    connectBtn.addEventListener('click', () => connectToServer(serverInput.value));
    testBtn.addEventListener('click', handleTest);
    cancelBtn.addEventListener('click', () => showView(setupView));

    const savedUrl = localStorage.getItem(STORAGE_KEY);
    if (savedUrl) {
      serverInput.value = savedUrl;
      // Auto-connect to saved URL
      connectToServer(savedUrl);
    } else {
      // Suggest default port
      serverInput.value = 'http://192.168.1.';
      showView(setupView);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
