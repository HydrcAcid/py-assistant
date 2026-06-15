// static/js/editor.js

// Initialize Lucide Icons
lucide.createIcons();

// Application State (window.virtualFiles is injected via index.html)
let files = window.virtualFiles || {};
let activeFile = 'main.py';
let codeEditor;
let expandedFolders = {};
let previousCodeBackup = '';
let pendingAIResponseCode = null;

// Initialize CodeMirror Editor
const editorElement = document.getElementById('editor-textarea');
codeEditor = CodeMirror.fromTextArea(editorElement, {
    lineNumbers: true,
    theme: 'dracula',
    mode: 'python',
    indentUnit: 4,
    tabSize: 4,
    lineWrapping: true,
    matchBrackets: true,
    autoCloseBrackets: true,
});

const chatInput = document.getElementById('chat-input');
const sendChatBtn = document.getElementById('send-chat-btn');

if (sendChatBtn && chatInput) {
    sendChatBtn.addEventListener('click', sendChatMessage);
    chatInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            if (!e.shiftKey) {
                e.preventDefault();
                sendChatMessage();
                chatInput.style.height = 'auto';
            }
        }
    });
}

function sendChatMessage() {
    const aiStatus = document.getElementById('ai-status');
    const message = chatInput.value.trim();
    if (!message) return;

    appendChatBubble('User', message, 'bg-slate-800 border border-slate-700 ml-4 self-end text-right');
    chatInput.value = '';

    aiStatus.textContent = 'Thinking...';
    aiStatus.className = 'text-[10px] text-purple-400 animate-pulse';

    const activeCode = codeEditor ? codeEditor.getValue() : '';

    fetch('/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            message: message,
            active_file: activeFile,
            file_content: activeCode
        })
    })
    .then(res => res.json())
    .then(resData => {
        aiStatus.textContent = 'Ready';
        aiStatus.className = 'text-[10px] text-gray-500';

        if (resData.success) {
            const aiResponse = resData.data;
            appendChatBubble('Gemini', aiResponse.reply, 'bg-purple-950/40 border border-purple-900/50 mr-4 text-left');

            if (aiResponse.code_updated_successfully && aiResponse.updated_code) {
                if (window.__pendingTestTargetFile) {
                    const targetFile = window.__pendingTestTargetFile;
                    window.__pendingTestTargetFile = null;

                    files[targetFile] = aiResponse.updated_code;

                    fetch('/save', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ filename: targetFile, code: aiResponse.updated_code })
                    });

                    loadFile(targetFile);
                    appendTerminalLog('System', `✨ Automatically created new test file: "${targetFile}" with generated test suites.`, 'text-emerald-400');
                } else {
                    previousCodeBackup = codeEditor.getValue();
                    pendingAIResponseCode = aiResponse.updated_code;
                    codeEditor.setValue(aiResponse.updated_code);

                    const diffBanner = document.getElementById('diff-action-banner');
                    if (diffBanner) {
                        diffBanner.classList.remove('hidden');
                        diffBanner.classList.add('flex');
                    }
                    appendTerminalLog('System', `✨ Previewing adjustments for "${activeFile}". Please accept or revert.`, 'text-purple-400');
                }
            }
        } else {
            appendChatBubble('System Error', resData.error, 'bg-red-950/40 border border-red-900 text-red-400 text-xs');
        }
    });
}

function appendChatBubble(sender, text, classes) {
    const chatMessages = document.getElementById('chat-messages');
    if (!chatMessages) return;

    const bubbleWrapper = document.createElement('div');
    bubbleWrapper.className = `flex flex-col space-y-1 ${sender === 'User' ? 'items-end' : 'items-start'}`;

    const label = document.createElement('span');
    label.className = 'text-[10px] text-gray-500 font-mono px-1';
    label.textContent = sender;

    const bubble = document.createElement('div');
    bubble.className = `p-2.5 rounded-lg text-xs leading-relaxed max-w-full break-words whitespace-pre-wrap ${classes}`;
    bubble.textContent = text;

    bubbleWrapper.appendChild(label);
    bubbleWrapper.appendChild(bubble);
    chatMessages.appendChild(bubbleWrapper);
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

function triggerQuickAction(actionPrompt) {
    if (!chatInput) return;
    chatInput.value = actionPrompt;
    chatInput.style.height = 'auto';
    chatInput.style.height = (chatInput.scrollHeight) + 'px';
    sendChatMessage();
}

function triggerImplementationAction() {
    const inlineBox = document.getElementById('impl-inline-box');
    const contextInput = document.getElementById('impl-context-input');
    if (inlineBox && contextInput) {
        inlineBox.classList.remove('hidden');
        inlineBox.classList.add('flex');
        contextInput.focus();
        contextInput.value = '';
    }
}

function cancelImplementationAction() {
    const inlineBox = document.getElementById('impl-inline-box');
    if (inlineBox) {
        inlineBox.classList.remove('flex');
        inlineBox.classList.add('hidden');
    }
}

function submitImplementationAction() {
    const inlineBox = document.getElementById('impl-inline-box');
    const contextInput = document.getElementById('impl-context-input');
    if (!contextInput) return;

    const extraContext = contextInput.value.trim();
    let basePrompt = "Generate implementation details and fill out missing logic skeletons.";
    if (extraContext !== "") {
        basePrompt += `\n\nAdditional User Constraints & Requirements:\n- ${extraContext}`;
    }

    triggerQuickAction(basePrompt);
    if (inlineBox) {
        inlineBox.classList.remove('flex');
        inlineBox.classList.add('hidden');
    }
}

function triggerTestsAction() {
    const inlineBox = document.getElementById('tests-inline-box');
    const filenameInput = document.getElementById('tests-filename-input');

    if (inlineBox && filenameInput) {
        inlineBox.classList.remove('hidden');
        inlineBox.classList.add('flex');

        let defaultTestName = 'main_tests.py';
        if (activeFile) {
            defaultTestName = activeFile.endsWith('.py') ? activeFile.replace('.py', '_tests.py') : activeFile + '_tests.py';
        }
        filenameInput.value = defaultTestName;
        filenameInput.focus();
    }
}

function cancelTestsAction() {
    const inlineBox = document.getElementById('tests-inline-box');
    if (inlineBox) {
        inlineBox.classList.remove('flex');
        inlineBox.classList.add('hidden');
    }
}

function submitTestsAction() {
    const inlineBox = document.getElementById('tests-inline-box');
    const filenameInput = document.getElementById('tests-filename-input');
    if (!filenameInput) return;

    const targetTestFile = filenameInput.value.trim();
    if (targetTestFile === '') return;

    if (inlineBox) {
        inlineBox.classList.remove('flex');
        inlineBox.classList.add('hidden');
    }

    const basePrompt = `Write a comprehensive suite of unit tests using standard library unittest frameworks. CRITICAL: The user wants to save these tests explicitly into a separate test module named "${targetTestFile}". Provide the complete python test code execution logic inside your JSON "updated_code" property field.`;
    window.__pendingTestTargetFile = targetTestFile;
    triggerQuickAction(basePrompt);
}

function acceptAIChanges() {
    if (pendingAIResponseCode !== null) {
        files[activeFile] = pendingAIResponseCode;
        fetch('/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ filename: activeFile, code: pendingAIResponseCode })
        });
        appendTerminalLog('System', `Changes applied successfully to "${activeFile}"`, 'text-emerald-400');
    }
    closeDiffBanner();
}

function revertAIChanges() {
    if (previousCodeBackup !== undefined) {
        codeEditor.setValue(previousCodeBackup);
        appendTerminalLog('System', `AI modifications to "${activeFile}" discarded.`, 'text-amber-500');
    }
    closeDiffBanner();
}

function closeDiffBanner() {
    previousCodeBackup = '';
    pendingAIResponseCode = null;
    const diffBanner = document.getElementById('diff-action-banner');
    if (diffBanner) {
        diffBanner.classList.remove('flex');
        diffBanner.classList.add('hidden');
    }
}

function buildTree(flatFiles) {
    const root = { name: 'root', type: 'folder', children: {}, path: '' };
    Object.keys(flatFiles).forEach(filePath => {
        if (!filePath) return;

        const isFolderOnly = filePath.endsWith('/');
        const cleanPath = isFolderOnly ? filePath.slice(0, -1) : filePath;
        const parts = cleanPath.split('/');

        let current = root;
        let currentPath = '';

        parts.forEach((part, index) => {
            currentPath = currentPath ? currentPath + '/' + part : part;
            const isLast = index === parts.length - 1;

            if (isLast && !isFolderOnly) {
                current.children[part] = { name: part, type: 'file', path: currentPath };
            } else {
                if (!current.children[part]) {
                    current.children[part] = { name: part, type: 'folder', children: {}, path: currentPath };
                }
                current = current.children[part];
            }
        });
    });
    return root;
}

function loadFile(filename) {
    activeFile = filename;
    document.getElementById('current-filename-label').textContent = filename;
    codeEditor.setValue(files[filename] || '');

    if (filename.endsWith('.json')) {
        codeEditor.setOption('mode', 'application/json');
    } else if (filename.endsWith('.js')) {
        codeEditor.setOption('mode', 'javascript');
    } else {
        codeEditor.setOption('mode', 'python');
    }

    document.getElementById('save-indicator').classList.add('hidden');
    renderFileList();
}

function renderFileList() {
    const listContainer = document.getElementById('file-tree');
    listContainer.innerHTML = '';

    const treeRoot = buildTree(files);

    function populateDOM(node, container, depth = 0) {
        const keys = Object.keys(node.children).sort((a, b) => {
            const typeA = node.children[a].type;
            const typeB = node.children[b].type;
            if (typeA !== typeB) return typeA === 'folder' ? -1 : 1;
            return a.localeCompare(b);
        });

        keys.forEach(key => {
            const child = node.children[key];
            const itemEl = document.createElement('div');
            itemEl.style.paddingLeft = `${depth * 10}px`;

            if (child.type === 'folder') {
                const isExpanded = expandedFolders[child.path] !== false;
                itemEl.className = "group flex items-center justify-between py-1 px-2 rounded hover:bg-[#1e1e2e]/60 text-gray-300 cursor-grab active:cursor-grabbing text-sm select-none transition-all";

                itemEl.setAttribute('draggable', 'true');
                itemEl.addEventListener('dragstart', (e) => {
                    e.stopPropagation();
                    e.dataTransfer.setData('text/plain', child.path);
                    e.dataTransfer.setData('isFolder', 'true');
                    itemEl.classList.add('opacity-40');
                });
                itemEl.addEventListener('dragend', () => itemEl.classList.remove('opacity-40'));
                itemEl.addEventListener('dragover', (e) => {
                    e.preventDefault(); e.stopPropagation();
                    itemEl.classList.add('bg-yellow-500/10', 'ring-1', 'ring-yellow-500/30');
                });
                itemEl.addEventListener('dragleave', () => itemEl.classList.remove('bg-yellow-500/10', 'ring-1', 'ring-yellow-500/30'));
                itemEl.addEventListener('drop', (e) => {
                    e.preventDefault(); e.stopPropagation();
                    itemEl.classList.remove('bg-yellow-500/10', 'ring-1', 'ring-yellow-500/30');
                    const sourcePath = e.dataTransfer.getData('text/plain');
                    const isFolder = e.dataTransfer.getData('isFolder') === 'true';
                    if (sourcePath && sourcePath !== child.path) moveItem(sourcePath, child.path, isFolder);
                });

                const folderLabel = document.createElement('div');
                folderLabel.className = "flex items-center space-x-1.5 truncate flex-1";
                const chevronIcon = isExpanded ? 'chevron-down' : 'chevron-right';
                folderLabel.innerHTML = `
                    <i data-lucide="${chevronIcon}" class="w-3.5 h-3.5 text-gray-500"></i>
                    <i data-lucide="folder" class="w-4 h-4 text-yellow-500 shrink-0"></i>
                    <span class="truncate font-medium text-gray-300">${child.name}</span>
                `;
                folderLabel.onclick = () => {
                    expandedFolders[child.path] = !isExpanded;
                    renderFileList();
                };
                itemEl.appendChild(folderLabel);

                const actionsDiv = document.createElement('div');
                actionsDiv.className = "opacity-0 group-hover:opacity-100 flex items-center space-x-1 shrink-0";

                const innerAddFile = document.createElement('button');
                innerAddFile.className = "text-gray-400 hover:text-white p-0.5";
                innerAddFile.innerHTML = '<i data-lucide="file-plus" class="w-3.5 h-3.5"></i>';
                innerAddFile.onclick = (e) => { e.stopPropagation(); openNewFileModal(child.path); };
                actionsDiv.appendChild(innerAddFile);

                const deleteFolderBtn = document.createElement('button');
                deleteFolderBtn.className = "text-gray-500 hover:text-red-400 p-0.5";
                deleteFolderBtn.innerHTML = '<i data-lucide="trash-2" class="w-3.5 h-3.5"></i>';
                deleteFolderBtn.onclick = (e) => { e.stopPropagation(); deleteVirtualFolder(child.path); };
                actionsDiv.appendChild(deleteFolderBtn);

                itemEl.appendChild(actionsDiv);
                container.appendChild(itemEl);

                if (isExpanded) {
                    const subContainer = document.createElement('div');
                    populateDOM(child, subContainer, depth + 1);
                    container.appendChild(subContainer);
                }
            } else {
                const isSelected = child.path === activeFile;
                itemEl.className = `group flex items-center justify-between py-1 px-2 rounded cursor-grab active:cursor-grabbing transition text-sm select-none ${
                    isSelected ? 'bg-[#2d2e3f] text-white font-medium border-l-2 border-yellow-500' : 'text-gray-400 hover:bg-[#1e1e2e]/50 hover:text-gray-200'
                }`;

                itemEl.setAttribute('draggable', 'true');
                itemEl.addEventListener('dragstart', (e) => {
                    e.stopPropagation();
                    e.dataTransfer.setData('text/plain', child.path);
                    e.dataTransfer.setData('isFolder', 'false');
                    itemEl.classList.add('opacity-40');
                });
                itemEl.addEventListener('dragend', () => itemEl.classList.remove('opacity-40'));

                const fileLabel = document.createElement('div');
                fileLabel.className = "flex items-center space-x-2 truncate flex-1 py-0.5";
                let iconName = 'file';
                if (child.name.endsWith('.py')) iconName = 'code-2';
                else if (child.name.endsWith('.json')) iconName = 'braces';
                else if (child.name.endsWith('.js')) iconName = 'file-json';

                fileLabel.innerHTML = `
                    <i data-lucide="${iconName}" class="w-3.5 h-3.5 text-blue-400 shrink-0"></i>
                    <span class="truncate">${child.name}</span>
                `;
                fileLabel.onclick = () => {
                    files[activeFile] = codeEditor.getValue();
                    loadFile(child.path);
                };
                itemEl.appendChild(fileLabel);

                if (child.path !== 'main.py') {
                    const actionsDiv = document.createElement('div');
                    actionsDiv.className = 'opacity-0 group-hover:opacity-100 flex items-center space-x-1 transition shrink-0';

                    const renameBtn = document.createElement('button');
                    renameBtn.className = 'text-gray-500 hover:text-yellow-400 p-0.5 transition';
                    renameBtn.innerHTML = '<i data-lucide="edit-2" class="w-3.5 h-3.5"></i>';
                    renameBtn.onclick = (e) => {
                        e.stopPropagation();
                        const newName = prompt(`Rename "${child.name}" to:`, child.name);
                        if (newName && newName.trim() !== '' && newName !== child.name) {
                            const pathSegments = child.path.split('/');
                            pathSegments[pathSegments.length - 1] = newName.trim();
                            renameVirtualFile(child.path, pathSegments.join('/'));
                        }
                    };
                    actionsDiv.appendChild(renameBtn);

                    const deleteBtn = document.createElement('button');
                    deleteBtn.className = 'text-gray-500 hover:text-red-400 p-0.5 transition';
                    deleteBtn.innerHTML = '<i data-lucide="trash-2" class="w-3.5 h-3.5"></i>';
                    deleteBtn.onclick = (e) => { e.stopPropagation(); deleteVirtualFile(child.path); };
                    actionsDiv.appendChild(deleteBtn);

                    itemEl.appendChild(actionsDiv);
                }
                container.appendChild(itemEl);
            }
        });
    }
    populateDOM(treeRoot, listContainer);
    lucide.createIcons();
}

function moveItem(source, targetFolder, isFolder) {
    fetch('/move-item', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: source, target_folder: targetFolder, is_folder: isFolder })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            if (isFolder) {
                const sourcePrefix = source.endsWith('/') ? source : source + '/';
                const targetPrefix = targetFolder ? (targetFolder.endsWith('/') ? targetFolder : targetFolder + '/') : '';
                const folderName = source.split('/').pop();
                const newPrefix = targetPrefix + folderName + '/';

                const updatedFiles = {};
                Object.keys(files).forEach(key => {
                    if (key === source || key === source + '/') updatedFiles[newPrefix] = files[key];
                    else if (key.startsWith(sourcePrefix)) updatedFiles[key.replace(sourcePrefix, newPrefix)] = files[key];
                    else updatedFiles[key] = files[key];
                });
                files = updatedFiles;
                if (activeFile.startsWith(sourcePrefix)) activeFile = activeFile.replace(sourcePrefix, newPrefix);
            } else {
                const fileContent = files[source];
                delete files[source];
                const filename = source.split('/').pop();
                const newPath = targetFolder ? `${targetFolder}/${filename}` : filename;
                files[newPath] = fileContent;
                if (activeFile === source) activeFile = newPath;
            }
            loadFile(activeFile);
            appendTerminalLog('System', `Moved "${source}" into "${targetFolder || 'Root'}"`, 'text-emerald-400');
        } else {
            appendTerminalLog('System', `Move failed: ${data.error}`, 'text-red-400');
        }
    }).catch(err => appendTerminalLog('Stderr', err.toString(), 'text-red-500'));
}

function deleteVirtualFile(filename) {
    fetch('/delete-file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: filename })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            delete files[filename];
            if (activeFile === filename) loadFile('main.py'); else renderFileList();
            appendTerminalLog(`System`, `Deleted file: ${filename}`, 'text-amber-500');
        }
    });
}

function renameVirtualFile(oldFilename, newFilename) {
    fetch('/rename-file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ old_filename: oldFilename, new_filename: newFilename })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            files[newFilename] = files[oldFilename];
            delete files[oldFilename];
            if (activeFile === oldFilename) activeFile = newFilename;
            loadFile(activeFile);
            appendTerminalLog('System', `Renamed "${oldFilename}" to "${newFilename}"`, 'text-emerald-400');
        } else {
            alert(`Rename failed: ${data.error}`);
        }
    }).catch(err => appendTerminalLog('Stderr', err.toString(), 'text-red-500'));
}

function deleteVirtualFolder(folderPath) {
    if (!confirm(`Are you sure you want to delete folder "${folderPath}" and all its contents?`)) return;

    fetch('/delete-folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folder_path: folderPath })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            Object.keys(files).forEach(key => {
                if (key === folderPath + '/' || key.startsWith(folderPath + '/')) delete files[key];
            });
            if (activeFile.startsWith(folderPath + '/')) loadFile('main.py'); else renderFileList();
            appendTerminalLog(`System`, `Deleted folder and contents of: "${folderPath}"`, 'text-red-400');
        }
    });
}

function appendTerminalLog(source, msg, classList = "text-gray-300") {
    const terminal = document.getElementById('terminal-output');
    const div = document.createElement('div');
    const timestamp = new Date().toLocaleTimeString();
    div.className = `border-l-2 pl-2 my-1 ${classList}`;

    if (source === 'System') div.innerHTML = `<span class="text-gray-500">[${timestamp}]</span> <strong class="text-blue-400">SYS:</strong> ${msg}`;
    else if (source === 'Stdout') div.innerHTML = `<span class="text-gray-500">[${timestamp}]</span> ${msg}`;
    else if (source === 'Stderr') div.innerHTML = `<span class="text-gray-500">[${timestamp}]</span> <strong class="text-red-400">ERR:</strong> <pre class="mt-1 whitespace-pre-wrap font-mono">${msg}</pre>`;

    terminal.appendChild(div);
    terminal.scrollTop = terminal.scrollHeight;
}

codeEditor.on('change', () => {
    if (codeEditor.getValue() !== files[activeFile]) {
        document.getElementById('save-indicator').classList.remove('hidden');
    }
});

document.getElementById('run-btn').addEventListener('click', () => {
    const runButton = document.getElementById('run-btn');
    const code = codeEditor.getValue();
    files[activeFile] = code;

    runButton.disabled = true;
    runButton.classList.add('opacity-75');
    document.getElementById('exec-status').textContent = "Executing...";
    document.getElementById('exec-status').className = "text-xs text-yellow-500 animate-pulse";

    appendTerminalLog('System', `Running program entry point: ${activeFile}...`, 'text-blue-400');

    fetch('/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: activeFile, code: code })
    })
    .then(response => response.json())
    .then(data => {
        if (data.stdout && data.stdout.trim() !== '') {
            data.stdout.split(/\r?\n/).forEach(line => appendTerminalLog('Stdout', line));
        }
        if (data.stderr && data.stderr.trim() !== '') {
            appendTerminalLog('Stderr', data.stderr, 'text-red-400 border-red-500');
        }
        if (!data.stdout && !data.stderr) {
            appendTerminalLog('System', "Program exited with code 0 (no output).", "text-gray-400");
        }
    })
    .catch(err => appendTerminalLog('Stderr', err.toString(), 'text-red-500'))
    .finally(() => {
        runButton.disabled = false;
        runButton.classList.remove('opacity-75');
        document.getElementById('exec-status').textContent = "Idle";
        document.getElementById('exec-status').className = "text-xs text-gray-500";
    });
});

function saveFile() {
    const code = codeEditor.getValue();
    files[activeFile] = code;
    fetch('/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: activeFile, code: code })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            document.getElementById('save-indicator').classList.add('hidden');
            appendTerminalLog('System', `Saved virtual filesystem: "${activeFile}"`, 'text-emerald-400');
        }
    });
}
document.getElementById('save-file-btn').addEventListener('click', saveFile);

document.getElementById('download-file-btn').addEventListener('click', () => {
    const blob = new Blob([codeEditor.getValue()], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.split('/').pop();
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    appendTerminalLog('System', `Local file download triggered for ${activeFile}.`, 'text-gray-400');
});

document.getElementById('clear-console-btn').addEventListener('click', () => {
    document.getElementById('terminal-output').innerHTML = '<div class="text-gray-500 italic">Console cleared.</div>';
});

document.getElementById('theme-selector').addEventListener('change', (e) => {
    codeEditor.setOption('theme', e.target.value);
});

const fileModal = document.getElementById('new-file-modal');
function openNewFileModal(parentFolder = '') {
    document.getElementById('file-parent-path').value = parentFolder ? parentFolder + '/' : '';
    fileModal.classList.remove('hidden');
    fileModal.classList.add('flex');
    document.getElementById('new-filename-input').focus();
}

document.getElementById('new-file-btn').addEventListener('click', () => openNewFileModal(''));
document.getElementById('file-modal-cancel').addEventListener('click', () => {
    fileModal.classList.add('hidden'); fileModal.classList.remove('flex');
    document.getElementById('new-filename-input').value = '';
});

document.getElementById('file-modal-create').addEventListener('click', () => {
    const prefix = document.getElementById('file-parent-path').value;
    const filename = document.getElementById('new-filename-input').value.trim();
    if (!filename) return;

    const fullPath = prefix + filename;
    fetch('/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: fullPath, code: '' })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            files[fullPath] = '';
            fileModal.classList.add('hidden'); fileModal.classList.remove('flex');
            document.getElementById('new-filename-input').value = '';
            loadFile(fullPath);
            appendTerminalLog('System', `Created virtual file: ${fullPath}`, 'text-emerald-400');
        } else {
            alert('Error creating file.');
        }
    });
});

const folderModal = document.getElementById('new-folder-modal');
document.getElementById('new-folder-btn').addEventListener('click', () => {
    folderModal.classList.remove('hidden'); folderModal.classList.add('flex');
    document.getElementById('new-folder-input').focus();
});

document.getElementById('folder-modal-cancel').addEventListener('click', () => {
    folderModal.classList.add('hidden'); folderModal.classList.remove('flex');
    document.getElementById('new-folder-input').value = '';
});

document.getElementById('folder-modal-create').addEventListener('click', () => {
    let folderPath = document.getElementById('new-folder-input').value.trim();
    if (!folderPath) return;
    if (!folderPath.endsWith('/')) folderPath += '/';

    fetch('/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: folderPath, code: '' })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            files[folderPath] = '';
            folderModal.classList.add('hidden'); folderModal.classList.remove('flex');
            document.getElementById('new-folder-input').value = '';
            renderFileList();
            appendTerminalLog('System', `Created virtual folder: ${folderPath}`, 'text-emerald-400');
        }
    });
});

const localUploader = document.getElementById('local-file-uploader');
document.getElementById('upload-btn').addEventListener('click', () => localUploader.click());
localUploader.addEventListener('change', (e) => {
    const selectedFiles = e.target.files;
    if (!selectedFiles.length) return;

    Array.from(selectedFiles).forEach(fileObj => {
        const reader = new FileReader();
        reader.onload = function(evt) {
            const content = evt.target.result;
            const pathName = fileObj.name;

            fetch('/save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ filename: pathName, code: content })
            })
            .then(res => res.json())
            .then(data => {
                if (data.success) {
                    files[pathName] = content;
                    loadFile(pathName);
                    appendTerminalLog('System', `Uploaded local workspace file: ${pathName}`, 'text-emerald-400');
                }
            });
        };
        reader.readAsText(fileObj);
    });
    localUploader.value = '';
});

const folderUploader = document.getElementById('workspace-folder-uploader');
document.getElementById('import-workspace-btn').addEventListener('click', () => {
    if (confirm("Are you sure you want to import a new workspace folder? This will completely REPLACE all current virtual files and folders.")) {
        folderUploader.click();
    }
});

document.getElementById('download-workspace-btn').addEventListener('click', () => {
    appendTerminalLog('System', 'Packaging project files into a ZIP archive...', 'text-amber-400');
    window.location.href = '/download-workspace';
});

folderUploader.addEventListener('change', async (e) => {
    const selectedFiles = e.target.files;
    if (!selectedFiles.length) return;

    appendTerminalLog('System', `Reading workspace folder with ${selectedFiles.length} items...`, 'text-yellow-500 animate-pulse');
    const importedWorkspace = {};

    const readPromises = Array.from(selectedFiles).map(file => {
        return new Promise((resolve) => {
            const pathSegments = file.webkitRelativePath.split('/');
            const folders = pathSegments.slice(0, -1);
            const hasDotFolder = folders.some(segment => segment.startsWith('.'));
            const lowerName = file.name.toLowerCase();
            const isSystemFile = file.name === '.DS_Store' ||
                                 file.webkitRelativePath.includes('__pycache__') ||
                                 hasDotFolder ||
                                 lowerName.endsWith('.pyc') ||
                                 lowerName.endsWith('.png') ||
                                 lowerName.endsWith('.jpg') ||
                                 lowerName.endsWith('.ico');

            if (isSystemFile) { return resolve(); }

            const reader = new FileReader();
            reader.onload = function(evt) {
                let relativePath = file.webkitRelativePath;
                const pathSegments = relativePath.split('/');
                if (pathSegments.length > 1) {
                    pathSegments.shift();
                    relativePath = pathSegments.join('/');
                }
                importedWorkspace[relativePath] = evt.target.result;
                resolve();
            };
            reader.onerror = () => resolve();
            reader.readAsText(file);
        });
    });

    await Promise.all(readPromises);

    fetch('/import-workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files: importedWorkspace })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            files = data.files;
            const fileKeys = Object.keys(files);
            let fileToLoad = 'main.py';
            if (!files[fileToLoad]) {
                const pyFile = fileKeys.find(k => k.endsWith('.py') && !k.endsWith('/'));
                const txtFile = fileKeys.find(k => !k.endsWith('/'));
                fileToLoad = pyFile || txtFile || fileKeys[0];
            }
            loadFile(fileToLoad);
            appendTerminalLog('System', `Import complete. Installed ${fileKeys.length} items into active sandbox.`, 'text-emerald-400 font-bold');
        } else {
            appendTerminalLog('System', `Error during folder replacement: ${data.error}`, 'text-red-400');
        }
    }).catch(err => appendTerminalLog('Stderr', err.toString(), 'text-red-500'))
    .finally(() => folderUploader.value = '');
});

const fileTreeContainer = document.getElementById('file-tree');
fileTreeContainer.addEventListener('dragover', (e) => {
    e.preventDefault();
    fileTreeContainer.classList.add('bg-white/[0.02]', 'ring-1', 'ring-yellow-500/20');
});
fileTreeContainer.addEventListener('dragleave', () => fileTreeContainer.classList.remove('bg-white/[0.02]', 'ring-1', 'ring-yellow-500/20'));
fileTreeContainer.addEventListener('drop', (e) => {
    e.preventDefault();
    fileTreeContainer.classList.remove('bg-white/[0.02]', 'ring-1', 'ring-yellow-500/20');
    const sourcePath = e.dataTransfer.getData('text/plain');
    const isFolder = e.dataTransfer.getData('isFolder') === 'true';
    if (sourcePath) moveItem(sourcePath, '', isFolder);
});

window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        saveFile();
    }
});

// Initialize App UI
loadFile('main.py');