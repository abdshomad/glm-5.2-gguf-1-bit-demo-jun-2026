// src/frontend/app.js

// State Variables
let chatHistory = [];
let isGenerating = false;
let checkHealthInterval = null;

// DOM Elements
const chatInput = document.getElementById('chat-input');
const sendBtn = document.getElementById('send-btn');
const clearBtn = document.getElementById('clear-btn');
const chatMessages = document.getElementById('chat-messages');
const welcomeContainer = document.getElementById('welcome-container');

// Settings
const reasoningEffort = document.getElementById('reasoning-effort');
const tempSlider = document.getElementById('temp-slider');
const tempVal = document.getElementById('temp-val');
const toppSlider = document.getElementById('topp-slider');
const toppVal = document.getElementById('topp-val');
const tokensSlider = document.getElementById('tokens-slider');
const tokensVal = document.getElementById('tokens-val');

// Stats Elements
const statSpeed = document.getElementById('stat-speed');
const statTtft = document.getElementById('stat-ttft');
const statTokens = document.getElementById('stat-tokens');
const statusDot = document.getElementById('status-dot');
const statusText = document.getElementById('status-text');

// Sync Slider Value Indicators
tempSlider.addEventListener('input', (e) => { tempVal.textContent = parseFloat(e.target.value).toFixed(2); });
toppSlider.addEventListener('input', (e) => { toppVal.textContent = parseFloat(e.target.value).toFixed(2); });
tokensSlider.addEventListener('input', (e) => { tokensVal.textContent = e.target.value; });

// Input Box Auto-growth and Key Handlers
chatInput.addEventListener('input', () => {
    chatInput.style.height = '44px';
    chatInput.style.height = (chatInput.scrollHeight) + 'px';
    sendBtn.disabled = chatInput.value.trim() === '' || isGenerating;
});

chatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        if (!sendBtn.disabled) {
            sendMessage();
        }
    }
});

// Clear Chat handler
clearBtn.addEventListener('click', () => {
    if (confirm('Clear entire conversation?')) {
        chatHistory = [];
        chatMessages.innerHTML = '';
        chatMessages.appendChild(welcomeContainer);
        welcomeContainer.style.display = 'flex';
        resetStats();
    }
});

// Helper: Preset Prompt Filler
window.fillPrompt = function(promptText) {
    chatInput.value = promptText;
    chatInput.dispatchEvent(new Event('input'));
    chatInput.focus();
};

function resetStats() {
    statSpeed.textContent = '-- t/s';
    statTtft.textContent = '-- ms';
    statTokens.textContent = '0';
}

// Health Check Logic
async function runHealthCheck() {
    try {
        const response = await fetch('/api/health');
        const data = await response.json();
        
        if (data.status === 'healthy' || (data.status === 'degraded' && data.llama_server === 'connected')) {
            statusDot.className = 'status-dot online';
            statusText.textContent = 'Ready';
        } else {
            statusDot.className = 'status-dot offline';
            statusText.textContent = 'llama-server Offline';
        }
    } catch (e) {
        statusDot.className = 'status-dot offline';
        statusText.textContent = 'Connection Error';
    }
}

// Run initial check and set periodic intervals
runHealthCheck();
checkHealthInterval = setInterval(runHealthCheck, 10000);

// API Chat Client & SSE Streaming Handler
async function sendMessage() {
    const text = chatInput.value.trim();
    if (!text || isGenerating) return;
    
    isGenerating = true;
    sendBtn.disabled = true;
    chatInput.disabled = true;
    
    // Hide Welcome Screen
    if (welcomeContainer.parentNode === chatMessages) {
        welcomeContainer.style.display = 'none';
    }
    
    // Append User Message
    appendMessage('user', text);
    chatInput.value = '';
    chatInput.style.height = '44px';
    
    // Prepare Request History
    chatHistory.push({ role: 'user', content: text });
    
    // Append Assistant Placeholder Bubble
    const assistantMessageId = 'msg-' + Date.now();
    const assistantBubble = appendMessage('assistant', '', assistantMessageId);
    const textNode = assistantBubble.querySelector('.text-node');
    
    // Prepare Stats
    let startTime = Date.now();
    let firstTokenTime = null;
    let tokenCount = 0;
    
    // Stream State variables
    let fullResponseText = "";
    let isThinking = false;
    let thinkingText = "";
    let thinkingContainer = null;
    let thinkingContentDiv = null;
    let thinkingTimerInterval = null;
    let thinkingDurationSeconds = 0;
    
    // Create custom container to wrap thinking and main text
    textNode.innerHTML = "";
    
    function createThinkingContainer() {
        isThinking = true;
        thinkingContainer = document.createElement('div');
        thinkingContainer.className = 'thinking-container';
        
        const header = document.createElement('div');
        header.className = 'thinking-header';
        header.innerHTML = `
            <div class="thinking-label-group">
                <span class="thinking-icon">⚙️</span>
                <span class="thinking-lbl">Thinking Process...</span>
            </div>
            <div style="display: flex; align-items: center; gap: 8px;">
                <span class="thinking-timer">0s</span>
                <span class="thinking-chevron">▼</span>
            </div>
        `;
        
        thinkingContentDiv = document.createElement('div');
        thinkingContentDiv.className = 'thinking-content';
        
        thinkingContainer.appendChild(header);
        thinkingContainer.appendChild(thinkingContentDiv);
        textNode.appendChild(thinkingContainer);
        
        // Collapsible trigger
        header.addEventListener('click', () => {
            thinkingContainer.classList.toggle('collapsed');
        });
        
        // Start thinking duration timer
        thinkingTimerInterval = setInterval(() => {
            thinkingDurationSeconds++;
            const timerSpan = header.querySelector('.thinking-timer');
            if (timerSpan) timerSpan.textContent = `${thinkingDurationSeconds}s`;
        }, 1000);
    }
    
    function finishThinking() {
        if (!isThinking) return;
        isThinking = false;
        if (thinkingTimerInterval) {
            clearInterval(thinkingTimerInterval);
            thinkingTimerInterval = null;
        }
        if (thinkingContainer) {
            thinkingContainer.classList.add('done');
            // Change icon to brain to indicate reasoning completed
            const iconSpan = thinkingContainer.querySelector('.thinking-icon');
            if (iconSpan) iconSpan.textContent = '🧠';
            const labelSpan = thinkingContainer.querySelector('.thinking-lbl');
            if (labelSpan) labelSpan.textContent = `Reasoned for ${thinkingDurationSeconds} seconds`;
            
            // Auto collapse thinking block after a delay to focus on final answer
            setTimeout(() => {
                if (thinkingContainer && !thinkingContainer.classList.contains('collapsed')) {
                    thinkingContainer.classList.add('collapsed');
                }
            }, 1000);
        }
    }
    
    // Create an area for the main response content
    const mainResponseDiv = document.createElement('div');
    mainResponseDiv.className = 'answer-content';
    textNode.appendChild(mainResponseDiv);
    
    try {
        const response = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                messages: chatHistory,
                temperature: parseFloat(tempSlider.value),
                top_p: parseFloat(toppSlider.value),
                reasoning_effort: reasoningEffort.value,
                max_tokens: parseInt(tokensSlider.value)
            })
        });
        
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        
        const reader = response.body.getReader();
        const decoder = new TextDecoder("utf-8");
        let buffer = "";
        
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop(); // keep last incomplete line
            
            for (const line of lines) {
                const cleanedLine = line.trim();
                if (!cleanedLine) continue;
                
                // Handle SSE format
                if (cleanedLine.startsWith('data: ')) {
                    const dataContent = cleanedLine.slice(6);
                    
                    if (dataContent === '[DONE]') continue;
                    if (dataContent.startsWith('[ERROR]')) {
                        mainResponseDiv.innerHTML += `<div style="color: var(--accent-rose); font-weight: 600;">${dataContent}</div>`;
                        continue;
                    }
                    
                    try {
                        const parsed = JSON.parse(dataContent);
                        const choice = parsed.choices?.[0];
                        if (!choice) continue;
                        
                        // Capture metrics
                        if (!firstTokenTime) {
                            firstTokenTime = Date.now();
                            const ttft = firstTokenTime - startTime;
                            statTtft.textContent = `${ttft} ms`;
                        }
                        
                        // Increment tokens count
                        tokenCount++;
                        statTokens.textContent = tokenCount;
                        
                        // Calculate speed
                        const elapsedSec = (Date.now() - firstTokenTime) / 1000;
                        if (elapsedSec > 0) {
                            const speed = (tokenCount / elapsedSec).toFixed(1);
                            statSpeed.textContent = `${speed} t/s`;
                        }
                        
                        // 1. Check for dedicated reasoning_content (DeepSeek / standard style)
                        if (choice.delta?.reasoning_content) {
                            const rContent = choice.delta.reasoning_content;
                            if (!thinkingContainer) {
                                createThinkingContainer();
                            }
                            thinkingText += rContent;
                            thinkingContentDiv.textContent = thinkingText;
                            thinkingContentDiv.scrollTop = thinkingContentDiv.scrollHeight;
                            continue;
                        }
                        
                        // 2. Parse inline tags (<thinking> / <thought>)
                        const deltaText = choice.delta?.content || "";
                        if (deltaText) {
                            fullResponseText += deltaText;
                            
                            // If we hit <thinking> or <thought> and don't have container yet, create it
                            if ((fullResponseText.includes('<thinking>') || fullResponseText.includes('<thought>')) && !thinkingContainer) {
                                createThinkingContainer();
                                // Clean up the tag from being printed in final answer
                                fullResponseText = fullResponseText.replace('<thinking>', '').replace('<thought>', '');
                            }
                            
                            // If we are currently in thinking mode
                            if (isThinking) {
                                // Check if we hit the closing tag
                                if (fullResponseText.includes('</thinking>') || fullResponseText.includes('</thought>')) {
                                    const splitTag = fullResponseText.includes('</thinking>') ? '</thinking>' : '</thought>';
                                    const parts = fullResponseText.split(splitTag);
                                    thinkingText += parts[0];
                                    thinkingContentDiv.textContent = thinkingText;
                                    
                                    // Complete thinking mode
                                    finishThinking();
                                    
                                    // Put remaining text into final answer
                                    fullResponseText = parts[1] || "";
                                    mainResponseDiv.innerHTML = formatMarkdown(fullResponseText);
                                } else {
                                    // Accumulate thinking text
                                    thinkingText += deltaText;
                                    thinkingContentDiv.textContent = thinkingText;
                                    thinkingContentDiv.scrollTop = thinkingContentDiv.scrollHeight;
                                }
                            } else {
                                // Append normally to main answer content
                                mainResponseDiv.innerHTML = formatMarkdown(fullResponseText);
                                chatMessages.scrollTop = chatMessages.scrollHeight;
                            }
                        }
                    } catch (err) {
                        // Keep parsing silent on minor chunk anomalies
                    }
                }
            }
        }
        
        // Clean up thinking timer if still running
        finishThinking();
        
        // If final text remains formatted
        mainResponseDiv.innerHTML = formatMarkdown(fullResponseText);
        chatHistory.push({ role: 'assistant', content: fullResponseText });
        
    } catch (error) {
        console.error("Error streaming chat:", error);
        mainResponseDiv.innerHTML += `<div style="color: var(--accent-rose); font-weight: 600; margin-top: 8px;">[DEMO ERROR] Failed to load response from local network. Check if backend is active.</div>`;
    } finally {
        isGenerating = false;
        sendBtn.disabled = chatInput.value.trim() === '';
        chatInput.disabled = false;
        chatInput.focus();
    }
}

// HTML Renderer helper: Basic Markdown formatter
function formatMarkdown(text) {
    if (!text) return "";
    
    // Protect raw tags or special content from HTML breaking
    let html = text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
        
    // Restore thinking tags if they escaped earlier (should not happen, but safe)
    html = html
        .replace(/&lt;thinking&gt;/g, "<thinking>")
        .replace(/&lt;\/thinking&gt;/g, "</thinking>")
        .replace(/&lt;thought&gt;/g, "<thought>")
        .replace(/&lt;\/thought&gt;/g, "</thought>");

    // Code blocks ```code```
    html = html.replace(/```([\s\S]*?)```/g, (match, code) => {
        return `<pre><code>${code.trim()}</code></pre>`;
    });

    // Inline code `code`
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

    // Bold text **bold**
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

    // Bullet lists
    html = html.replace(/^\s*-\s+(.+)$/gm, '<li>$1</li>');
    html = html.replace(/(<li>.*<\/li>)/s, '<ul>$1</ul>');

    // Paragraphs
    html = html.split('\n\n').map(p => {
        if (p.trim().startsWith('<pre>') || p.trim().startsWith('<ul>') || p.trim().startsWith('<li>')) {
            return p;
        }
        return `<p>${p.replace(/\n/g, '<br>')}</p>`;
    }).join('');

    return html;
}

// Append Message Bubble
function appendMessage(role, content, id = null) {
    const messageDiv = document.createElement('div');
    messageDiv.className = `message ${role}`;
    if (id) messageDiv.id = id;
    
    const avatarDiv = document.createElement('div');
    avatarDiv.className = 'avatar';
    avatarDiv.textContent = role === 'user' ? 'U' : 'AI';
    
    const bubbleDiv = document.createElement('div');
    bubbleDiv.className = 'message-bubble';
    
    const textNode = document.createElement('div');
    textNode.className = 'text-node';
    textNode.innerHTML = role === 'user' ? formatMarkdown(content) : content;
    
    bubbleDiv.appendChild(textNode);
    messageDiv.appendChild(avatarDiv);
    messageDiv.appendChild(bubbleDiv);
    
    chatMessages.appendChild(messageDiv);
    chatMessages.scrollTop = chatMessages.scrollHeight;
    
    return messageDiv;
}
