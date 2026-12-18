let securepassTabId = null;
const scannedUrlCache = new Map();

const SAFE_DOMAINS_WHITELIST = [
  "google.com", "google.np", "google.co.in", "google.co.uk", "google.ca", "google.de", "google.fr",
  "bing.com", "duckduckgo.com", "yahoo.com", "baidu.com", "yandex.com",
  "facebook.com", "github.com", "youtube.com", "microsoft.com", "apple.com",
  "amazon.com", "wikipedia.org", "linkedin.com", "twitter.com", "x.com",
  "instagram.com", "reddit.com", "stackoverflow.com", "localhost",
  "whatsapp.com", "whatsapp.net", "web.whatsapp.com", "meta.com", "messenger.com"
];

function isWhitelistedUrl(url) {
  if (!url || !url.startsWith("http")) return true;
  const lowerUrl = url.toLowerCase();
  if (lowerUrl.includes("sp_bypass_phishing=true") || lowerUrl.includes("warning.html")) {
    return true;
  }
  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "securepass.com" || hostname.endsWith(".securepass.com")) {
      return true;
    }
    return SAFE_DOMAINS_WHITELIST.some(d => hostname === d || hostname.endsWith("." + d));
  } catch {
    return false;
  }
}

async function scanUrlWithAi(url) {
  if (!url || !url.startsWith("http")) return { is_safe: true, prediction: "good" };

  if (isWhitelistedUrl(url)) {
    return { is_safe: true, prediction: "good" };
  }

  if (scannedUrlCache.has(url)) {
    return scannedUrlCache.get(url);
  }

  try {
    const res = await fetch("http://localhost:8000/api/scan-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: url })
    });
    if (res.ok) {
      const data = await res.json();
      scannedUrlCache.set(url, data);
      return data;
    }
  } catch (err) {
    console.warn("SecurePass AI Scan failed:", err);
  }
  return { is_safe: true, prediction: "good" };
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  const url = changeInfo.url || tab.url;
  if (url && url.startsWith("http")) {
    if (isWhitelistedUrl(url)) {
      return;
    }

    try {
      const scanResult = await scanUrlWithAi(url);

      if (scanResult && (!scanResult.is_safe || scanResult.prediction === "bad" || scanResult.prediction === "phishing")) {
        console.warn("⚠️ SECUREPASS AI PHISHING DETECTED:", url, scanResult);

        if (chrome.notifications) {
          try {
            chrome.notifications.create(`phishing-${tabId}-${Date.now()}`, {
              type: "basic",
              iconUrl: "icon128.png",
              title: "🚨 SECUREPASS AI: PHISHING BLOCKED",
              message: `Blocked dangerous phishing site: ${new URL(url).hostname}!`,
              priority: 2
            });
          } catch {}
        }

        const warningUrl = chrome.runtime.getURL("warning.html?url=" + encodeURIComponent(url));
        chrome.tabs.update(tabId, { url: warningUrl }).catch(err => console.log("Tab update err:", err));

        if (securepassTabId) {
          chrome.tabs.sendMessage(securepassTabId, {
            type: "REQ_LOG_ACTION",
            action: "ai_url_scanned_phishing"
          }).catch(() => { });
        }
      }
    } catch (e) {
      console.log("URL scan error:", e);
    }
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log("Background received message:", message);

  if (message.type === "SECUREPASS_REGISTER_TAB") {
    securepassTabId = sender.tab.id;
    console.log("SecurePass Web Tab registered with ID:", securepassTabId);
    sendResponse({ success: true });
    return true;
  }

  if (message.type === "CHECK_URL_PHISHING") {
    scanUrlWithAi(message.url).then(data => {
      sendResponse({ result: data, isPhishing: !data.is_safe || data.prediction === "bad" });
    });
    return true;
  }

  if (message.type === "GET_CREDENTIALS") {
    const tabUrl = sender.tab ? sender.tab.url : "";
    scanUrlWithAi(tabUrl).then(scanRes => {
      if (scanRes && (!scanRes.is_safe || scanRes.prediction === "bad" || scanRes.prediction === "phishing")) {
        console.warn("🔒 Refusing vault credentials for phishing site:", tabUrl);
        if (sender.tab && sender.tab.id) {
          chrome.tabs.sendMessage(sender.tab.id, {
            type: "AUTOFILL_CREDENTIALS",
            data: null,
            error: "Phishing site detected. Password vault access blocked for safety."
          }).catch(() => {});
        }
        return;
      }
      if (sender.tab && sender.tab.id) {
        sendToSecurePassTab({
          type: "REQ_CREDENTIALS",
          domain: message.domain,
          requesterTabId: sender.tab.id
        }).then((sent) => {
          if (!sent) {
            chrome.tabs.sendMessage(sender.tab.id, {
              type: "AUTOFILL_CREDENTIALS",
              data: null,
              error: "SecurePass web app dashboard is not open. Please open and unlock it."
            }).catch(() => {});
          }
        });
      }
    });
    sendResponse({ status: "searching" });
    return true;
  }

  if (message.type === "RELAY_CREDENTIALS") {
    const { requesterTabId, credentials, allLogins } = message;
    if (requesterTabId) {
      chrome.tabs.sendMessage(requesterTabId, {
        type: "AUTOFILL_CREDENTIALS",
        data: credentials,
        allLogins: allLogins
      }).catch(() => {});
    }
    sendResponse({ success: true });
    return true;
  }

  if (message.type === "SAVE_CREDENTIALS") {
    sendToSecurePassTab({
      type: "REQ_SAVE_CREDENTIALS",
      credentials: message.credentials
    }).then((sent) => {
      sendResponse(sent ? { success: true } : { error: "SecurePass web app not connected" });
    });
    return true;
  }

  if (message.type === "SAVE_CREDENTIALS_LOG") {
    sendToSecurePassTab({
      type: "REQ_LOG_ACTION",
      action: message.action
    }).then((sent) => {
      sendResponse(sent ? { success: true } : { error: "SecurePass web app not connected" });
    });
    return true;
  }

  if (message.type === "POPUP_GET_STATUS") {
    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      let isPhishing = false;
      let tabUrl = "";
      if (tabs.length > 0 && tabs[0].url) {
        tabUrl = tabs[0].url;
        const scanRes = await scanUrlWithAi(tabUrl);
        if (scanRes && (!scanRes.is_safe || scanRes.prediction === "bad" || scanRes.prediction === "phishing")) {
          isPhishing = true;
        }
      }
      findSecurePassTab().then(tabId => {
        if (tabId) {
          securepassTabId = tabId;
          sendResponse({ connected: true, isPhishing, url: tabUrl });
        } else {
          securepassTabId = null;
          sendResponse({ connected: false, isPhishing, url: tabUrl });
        }
      });
    });
    return true;
  }

  if (message.type === "POPUP_GET_CREDENTIALS") {
    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      if (tabs.length > 0 && tabs[0].url) {
        const scanRes = await scanUrlWithAi(tabs[0].url);
        if (scanRes && (!scanRes.is_safe || scanRes.prediction === "bad" || scanRes.prediction === "phishing")) {
          chrome.runtime.sendMessage({
            type: "POPUP_CREDENTIALS_RESULT",
            credentials: [],
            isPhishing: true,
            domain: message.domain
          }).catch(() => {});
          sendResponse({ status: "phishing_blocked" });
          return;
        }
      }
      const sent = await sendToSecurePassTab({
        type: "REQ_POPUP_CREDENTIALS",
        domain: message.domain
      });
      if (sent) {
        sendResponse({ status: "requested" });
      } else {
        sendResponse({ error: "SecurePass web app not connected" });
      }
    });
    return true;
  }

  if (message.type === "RELAY_POPUP_CREDENTIALS") {
    chrome.runtime.sendMessage({
      type: "POPUP_CREDENTIALS_RESULT",
      credentials: message.credentials
    }).catch(() => {});
    sendResponse({ success: true });
    return true;
  }
});

async function sendToSecurePassTab(payload) {
  if (securepassTabId) {
    try {
      await chrome.tabs.sendMessage(securepassTabId, payload);
      return true;
    } catch {
      securepassTabId = null;
    }
  }
  const tabId = await findSecurePassTab();
  if (!tabId) return false;
  securepassTabId = tabId;
  try {
    await chrome.tabs.sendMessage(securepassTabId, payload);
    return true;
  } catch {
    securepassTabId = null;
    return false;
  }
}

async function findSecurePassTab() {
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (tab.url && (tab.url.includes("localhost:3000") || tab.url.includes("localhost:5173") || tab.url.includes("securepass.com"))) {
      return tab.id;
    }
  }
  return null;
}

chrome.action?.onClicked?.addListener(() => {
  chrome.tabs.create({ url: "http://localhost:5173/vault" });
});
