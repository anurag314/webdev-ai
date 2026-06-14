// ─── State ───────────────────────────────────────────────────────────────────
let apiKey = localStorage.getItem('AQ.Ab8RN6LbcU6OEw9TTRPfGxPnA0wDNCZxIoSa2pmyvYs3nG0SsA') || '';
let chatHistory = [];        // { role, parts } – Gemini conversation history
let savedChats = JSON.parse(localStorage.getItem('saved_chats') || '[]');
let currentChatId = null;
let isGenerating = false;
// Enable mock mode when URL contains ?mock=1 — useful for offline smoke tests
const USE_MOCK = new URLSearchParams(location.search).get('mock') === '1';

// ─── DOM refs ────────────────────────────────────────────────────────────────
const sidebar          = document.getElementById('sidebar');
const toggleSidebar    = document.getElementById('toggleSidebar');
const toggleSidebarMob = document.getElementById('toggleSidebarMobile');
const newChatBtn       = document.getElementById('newChatBtn');
const chatHistoryEl    = document.getElementById('chatHistory');
const welcomeScreen    = document.getElementById('welcomeScreen');
const chatSection      = document.getElementById('chatSection');
const messagesContainer= document.getElementById('messagesContainer');
const userInput        = document.getElementById('userInput');
const sendBtn          = document.getElementById('sendBtn');
const micBtn           = document.getElementById('micBtn');
const apiModal         = document.getElementById('apiModal');
const apiKeyInput      = document.getElementById('apiKeyInput');
const saveApiKeyBtn    = document.getElementById('saveApiKey');

// ─── Init ─────────────────────────────────────────────────────────────────────
function init() {
  if (!apiKey) {
    apiModal.classList.remove('hidden');
  }
  renderChatHistory();
  setupListeners();
}

// ─── Listeners ───────────────────────────────────────────────────────────────
function setupListeners() {
  // Sidebar toggle
  toggleSidebar.addEventListener('click', () => sidebar.classList.toggle('collapsed'));
  toggleSidebarMob.addEventListener('click', () => sidebar.classList.toggle('mobile-open'));

  // New chat
  newChatBtn.addEventListener('click', startNewChat);

  // Send button
  sendBtn.addEventListener('click', handleSend);

  // Textarea: auto-grow + enter to send
  userInput.addEventListener('input', () => {
    userInput.style.height = 'auto';
    userInput.style.height = Math.min(userInput.scrollHeight, 180) + 'px';
    sendBtn.disabled = userInput.value.trim() === '' || isGenerating;
  });

  userInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!sendBtn.disabled) handleSend();
    }
  });

  // Suggestion cards
  document.querySelectorAll('.suggestion-card').forEach(card => {
    card.addEventListener('click', () => {
      userInput.value = card.dataset.prompt;
      userInput.dispatchEvent(new Event('input'));
      handleSend();
    });
  });

  // Save API key
  saveApiKeyBtn.addEventListener('click', () => {
    const key = apiKeyInput.value.trim();
    if (!key) { shake(apiKeyInput); return; }
    apiKey = key;
    localStorage.setItem('gemini_api_key', key);
    apiModal.classList.add('hidden');
    showToast('API key saved!');
  });
  apiKeyInput.addEventListener('keydown', e => { if (e.key === 'Enter') saveApiKeyBtn.click(); });

  // Mic (Web Speech API)
  setupMic();
}

// ─── Chat Flow ────────────────────────────────────────────────────────────────
async function handleSend() {
  const text = userInput.value.trim();
  if (!text || isGenerating) return;

  // Show chat section
  welcomeScreen.style.display = 'none';
  chatSection.classList.add('visible');

  // Reset input
  userInput.value = '';
  userInput.style.height = 'auto';
  sendBtn.disabled = true;

  // Append user message
  appendUserMessage(text);

  // Scroll
  scrollToBottom();

  // Show typing
  const typingEl = appendTypingIndicator();

  isGenerating = true;
  sendBtn.disabled = true;

  try {
    const reply = await callGeminiAPI(text);
    typingEl.remove();
    appendAIMessage(reply);
  } catch (err) {
    typingEl.remove();
    appendAIMessage(`⚠️ **Error:** ${err.message}\n\nPlease check your API key or try again.`);
  }

  isGenerating = false;
  sendBtn.disabled = userInput.value.trim() === '';

  saveChatToHistory(text);
  scrollToBottom();
}

// ─── Gemini API ───────────────────────────────────────────────────────────────
async function callGeminiAPI(userText) {
  chatHistory.push({ role: 'user', parts: [{ text: userText }] });

  // When running locally for tests, use the mock endpoint on the same origin.
  const url = USE_MOCK
    ? '/mock-gemini'
    : `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`;

  const body = {
    contents: chatHistory,
    generationConfig: {
      temperature: 0.8,
      topK: 40,
      topP: 0.95,
      maxOutputTokens: 2048
    },
    safetySettings: [
      { category: 'HARM_CATEGORY_HARASSMENT',        threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
      { category: 'HARM_CATEGORY_HATE_SPEECH',       threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
      { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
      { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' }
    ]
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    const msg = errData?.error?.message || `HTTP ${res.status}`;
    throw new Error(msg);
  }

  const data = await res.json();
  const replyText = data?.candidates?.[0]?.content?.parts?.[0]?.text || 'No response received.';

  // Push model reply to history
  chatHistory.push({ role: 'model', parts: [{ text: replyText }] });

  return replyText;
}

// ─── Render Messages ──────────────────────────────────────────────────────────
function appendUserMessage(text) {
  const el = document.createElement('div');
  el.className = 'message user-message';
  el.innerHTML = `<div class="user-bubble">${escapeHTML(text)}</div>`;
  messagesContainer.appendChild(el);
}

function appendAIMessage(mdText) {
  const el = document.createElement('div');
  el.className = 'message ai-message';
  el.innerHTML = `
    <div class="ai-message-header">
      <div class="ai-avatar">
        <span class="material-icons-round">auto_awesome</span>
      </div>
      <span class="ai-name">Gemini</span>
    </div>
    <div class="ai-bubble">${parseMarkdown(mdText)}</div>
    <div class="message-actions">
      <button class="action-btn copy-btn" title="Copy">
        <span class="material-icons-round">content_copy</span> Copy
      </button>
      <button class="action-btn like-btn" title="Good response">
        <span class="material-icons-round">thumb_up</span>
      </button>
      <button class="action-btn dislike-btn" title="Bad response">
        <span class="material-icons-round">thumb_down</span>
      </button>
    </div>
  `;
  messagesContainer.appendChild(el);

  // Copy button
  el.querySelector('.copy-btn').addEventListener('click', () => {
    navigator.clipboard.writeText(mdText).then(() => showToast('Copied!'));
  });

  // Like/Dislike (visual only)
  el.querySelector('.like-btn').addEventListener('click', function() {
    this.style.color = 'var(--accent-blue)';
    showToast('Glad it helped!');
  });
  el.querySelector('.dislike-btn').addEventListener('click', function() {
    this.style.color = '#f28b82';
    showToast('Thanks for the feedback');
  });
}

function appendTypingIndicator() {
  const el = document.createElement('div');
  el.className = 'message ai-message typing-indicator';
  el.innerHTML = `
    <div class="ai-message-header">
      <div class="ai-avatar"><span class="material-icons-round">auto_awesome</span></div>
      <span class="ai-name">Gemini</span>
    </div>
    <div class="typing-dots">
      <span></span><span></span><span></span>
    </div>
  `;
  messagesContainer.appendChild(el);
  return el;
}

// ─── Markdown Parser ──────────────────────────────────────────────────────────
function parseMarkdown(text) {
  // Escape HTML first (except our own tags)
  let html = text
    // Code blocks (must come first)
    .replace(/```(\w*)\n?([\s\S]*?)```/g, (_, lang, code) =>
      `<pre><code class="language-${lang}">${escapeHTML(code.trim())}</code></pre>`)
    // Inline code
    .replace(/`([^`]+)`/g, (_, c) => `<code>${escapeHTML(c)}</code>`)
    // Headings
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    .replace(/^# (.+)$/gm, '<h1>$1</h1>')
    // Bold + italic
    .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    // Unordered list
    .replace(/^[\*\-] (.+)$/gm, '<li>$1</li>')
    .replace(/(<li>.*<\/li>\n?)+/g, m => `<ul>${m}</ul>`)
    // Ordered list
    .replace(/^\d+\. (.+)$/gm, '<li>$1</li>')
    // Horizontal rule
    .replace(/^---$/gm, '<hr>')
    // Line breaks → paragraphs
    .replace(/\n\n/g, '</p><p>')
    .replace(/\n/g, '<br>');

  // Wrap in paragraph if not already block-level
  if (!html.startsWith('<')) html = `<p>${html}</p>`;
  return html;
}

function escapeHTML(str) {
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ─── Chat History Sidebar ─────────────────────────────────────────────────────
function saveChatToHistory(firstMessage) {
  if (!currentChatId) {
    currentChatId = Date.now();
    const label = firstMessage.slice(0, 40) + (firstMessage.length > 40 ? '…' : '');
    savedChats.unshift({ id: currentChatId, label, history: chatHistory });
    localStorage.setItem('saved_chats', JSON.stringify(savedChats.slice(0, 30)));
    renderChatHistory();
  }
}

function renderChatHistory() {
  chatHistoryEl.innerHTML = '';
  savedChats.forEach(chat => {
    const li = document.createElement('li');
    li.textContent = chat.label;
    li.dataset.id = chat.id;
    if (chat.id === currentChatId) li.classList.add('active');
    li.addEventListener('click', () => loadChat(chat));
    chatHistoryEl.appendChild(li);
  });
}

function loadChat(chat) {
  currentChatId = chat.id;
  chatHistory = chat.history;
  messagesContainer.innerHTML = '';
  welcomeScreen.style.display = 'none';
  chatSection.classList.add('visible');

  // Replay messages visually
  chat.history.forEach(entry => {
    if (entry.role === 'user') appendUserMessage(entry.parts[0].text);
    else appendAIMessage(entry.parts[0].text);
  });

  renderChatHistory();
  scrollToBottom();
}

function startNewChat() {
  currentChatId = null;
  chatHistory = [];
  messagesContainer.innerHTML = '';
  welcomeScreen.style.display = '';
  chatSection.classList.remove('visible');
  userInput.value = '';
  userInput.style.height = 'auto';
  sendBtn.disabled = true;
  renderChatHistory();
}

// ─── Mic / Voice Input ────────────────────────────────────────────────────────
function setupMic() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) { micBtn.style.display = 'none'; return; }

  const recognition = new SpeechRecognition();
  recognition.continuous = false;
  recognition.interimResults = false;
  recognition.lang = 'en-US';

  let recording = false;

  micBtn.addEventListener('click', () => {
    if (recording) { recognition.stop(); return; }
    recognition.start();
    micBtn.classList.add('recording');
    recording = true;
    showToast('Listening…');
  });

  recognition.onresult = (e) => {
    const transcript = e.results[0][0].transcript;
    userInput.value = transcript;
    userInput.dispatchEvent(new Event('input'));
  };

  recognition.onend = () => {
    micBtn.classList.remove('recording');
    recording = false;
  };

  recognition.onerror = () => {
    micBtn.classList.remove('recording');
    recording = false;
    showToast('Mic error. Try again.');
  };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function scrollToBottom() {
  chatSection.scrollTop = chatSection.scrollHeight;
}

function showToast(message) {
  let toast = document.querySelector('.toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'toast';
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 2500);
}

function shake(el) {
  el.style.animation = 'none';
  el.getBoundingClientRect();
  el.style.animation = 'shake 0.4s ease';
  el.addEventListener('animationend', () => { el.style.animation = ''; }, { once: true });
}

// Add shake keyframes dynamically
const style = document.createElement('style');
style.textContent = `
  @keyframes shake {
    0%,100%{transform:translateX(0)}
    20%{transform:translateX(-6px)}
    40%{transform:translateX(6px)}
    60%{transform:translateX(-4px)}
    80%{transform:translateX(4px)}
  }
`;
document.head.appendChild(style);

// ─── Start ────────────────────────────────────────────────────────────────────
init();
