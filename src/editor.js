// Monaco Editor 封装模块
import * as monaco from 'monaco-editor';
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import cssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker';
import htmlWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker';
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker';
import { store } from './store.js';
import { isImageFile, isBinaryFile, getMime, getExt, normalizeBase64 } from './fileTypes.js';

// 配置 Monaco worker 环境
self.MonacoEnvironment = {
  getWorker(_, label) {
    if (label === 'json') return new jsonWorker();
    if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker();
    if (label === 'html' || label === 'handlebars' || label === 'razor') return new htmlWorker();
    if (label === 'typescript' || label === 'javascript') return new tsWorker();
    return new editorWorker();
  }
};

class Editor {
  constructor(container) {
    this.container = container;
    this.editor = null;
    this.currentFile = null;
    this.onContentChange = null;
    this._debounceTimer = null;
    this._binaryPreview = document.getElementById('binary-preview');
    this._init();
  }

  _init() {
    this.editor = monaco.editor.create(this.container, {
      value: '',
      language: 'plaintext',
      theme: 'vs-dark',
      automaticLayout: true,
      fontSize: 14,
      lineNumbers: 'on',
      minimap: { enabled: true },
      scrollBeyondLastLine: false,
      wordWrap: 'on',
      tabSize: 2,
      renderWhitespace: 'selection',
      bracketPairColorization: { enabled: true },
      padding: { top: 8 },
    });

    // 内容变更 - 300ms 防抖
    this.editor.onDidChangeModelContent(() => {
      if (!this.currentFile) return;
      if (isImageFile(this.currentFile) || isBinaryFile(this.currentFile)) return;
      const content = this.editor.getValue();
      store.updateFile(this.currentFile, content);

      if (this._debounceTimer) clearTimeout(this._debounceTimer);
      this._debounceTimer = setTimeout(() => {
        if (this.onContentChange) {
          this.onContentChange(this.currentFile, content);
        }
      }, 300);
    });
  }

  _getDataUri(path, content) {
    if (!content) return null;
    // 已经是 data URI
    if (content.startsWith('data:')) return content;
    const ext = getExt(path);
    // SVG 是文本格式
    if (ext === 'svg') {
      return 'data:image/svg+xml;utf8,' + encodeURIComponent(content);
    }
    const mime = getMime(path);
    // 标准化 base64 后构建 data URI
    const normalized = normalizeBase64(content);
    return `data:${mime};base64,${normalized}`;
  }

  _showBinaryPreview(path, content) {
    // 确保 Monaco 隐藏，二进制预览可见
    this.container.style.display = 'none';

    if (!this._binaryPreview) {
      // 后备：如果没有二进制预览元素，在 Monaco 中显示提示
      this.container.style.display = '';
      this._setEditorContent('(二进制文件，无法以文本显示)', 'plaintext');
      this.editor.updateOptions({ readOnly: true });
      return;
    }

    this._binaryPreview.classList.remove('hidden');

    if (isImageFile(path)) {
      const uri = this._getDataUri(path, content);
      if (uri) {
        this._binaryPreview.innerHTML = `<div class="binary-info">
          <div class="binary-label">${this._escape(path)}</div>
          <div class="binary-image-wrap"><img src="${uri}" alt="${this._escape(path)}" onerror="this.parentElement.innerHTML='<div class=binary-hint>图片数据无效，请重新导入或修改 base64 内容</div>'" /></div>
          <div class="binary-actions">
            <button class="binary-action-btn" id="binary-replace">更改图片内容</button>
          </div>
          <div id="binary-input-area" class="binary-input-area hidden">
            <textarea id="binary-input-ta" class="binary-input-ta" placeholder="粘贴图片 base64 数据..."></textarea>
            <div class="binary-input-actions">
              <button class="binary-action-btn" id="binary-save">保存</button>
              <button class="binary-action-btn binary-action-cancel" id="binary-cancel">取消</button>
            </div>
          </div>
        </div>`;
        setTimeout(() => this._bindBinaryActions(path));
        return;
      }
      // 图片内容为空
      this._binaryPreview.innerHTML = `<div class="binary-info">
        <div class="binary-label">${this._escape(path)}</div>
        <div class="binary-hint">粘贴图片 base64 数据（无需前缀 data:...）：</div>
        <div class="binary-input-area">
          <textarea id="binary-input-ta" class="binary-input-ta" placeholder="iVBORw0KGgo..."></textarea>
          <div class="binary-input-actions">
            <button class="binary-action-btn" id="binary-save">保存</button>
          </div>
        </div>
      </div>`;
      setTimeout(() => this._bindBinaryActions(path));
      return;
    }

    // 其他二进制文件
    this._binaryPreview.innerHTML = `<div class="binary-info">
      <div class="binary-label">${this._escape(path)}</div>
      <div class="binary-hint">二进制文件，无法在编辑器中查看。</div>
    </div>`;
  }

  _bindBinaryActions(path) {
    const replaceBtn = document.getElementById('binary-replace');
    const cancelBtn = document.getElementById('binary-cancel');
    const saveBtn = document.getElementById('binary-save');
    const inputArea = document.getElementById('binary-input-area');
    const textarea = document.getElementById('binary-input-ta');

    if (replaceBtn && inputArea) {
      replaceBtn.addEventListener('click', () => {
        inputArea.classList.remove('hidden');
        replaceBtn.style.display = 'none';
        if (textarea) textarea.focus();
      });
    }

    if (cancelBtn && inputArea && replaceBtn) {
      cancelBtn.addEventListener('click', () => {
        inputArea.classList.add('hidden');
        replaceBtn.style.display = '';
        if (textarea) textarea.value = '';
      });
    }

    if (saveBtn && textarea) {
      saveBtn.addEventListener('click', () => {
        const val = textarea.value.trim();
        if (!val) return;
        // 如果用户粘贴了 data: 前缀，只保留 base64 部分
        let cleaned = val;
        if (cleaned.startsWith('data:')) {
          const commaIdx = cleaned.indexOf(',');
          if (commaIdx > -1) cleaned = cleaned.substring(commaIdx + 1);
        }
        store.updateFile(path, cleaned);
        const content = store.getFile(path);
        this._showBinaryPreview(path, content);
        if (this.onContentChange) {
          this.onContentChange(path, cleaned);
        }
      });
    }
  }

  _escape(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  getLanguage(path) {
    const ext = getExt(path);
    const langMap = {
      html: 'html', htm: 'html',
      css: 'css', scss: 'scss', less: 'less',
      js: 'javascript', mjs: 'javascript', cjs: 'javascript',
      ts: 'typescript',
      tsx: 'typescript',
      jsx: 'javascript',
      json: 'json',
      md: 'markdown',
      xml: 'xml',
      svg: 'xml',
    };
    return langMap[ext] || 'plaintext';
  }

  _setEditorContent(content, language) {
    const model = this.editor.getModel();
    const value = typeof content === 'string' ? content : '';
    if (model) {
      model.setValue(value);
      monaco.editor.setModelLanguage(model, language);
    } else {
      const newModel = monaco.editor.createModel(value, language);
      this.editor.setModel(newModel);
    }
  }

  openFile(path) {
    if (this.currentFile === path) return;

    this.currentFile = path;
    const content = store.getFile(path);

    // 二进制文件：显示预览，隐藏 Monaco
    if (isImageFile(path) || isBinaryFile(path)) {
      this._showBinaryPreview(path, content);
      return;
    }

    // 文本文件：显示 Monaco，隐藏二进制预览
    if (this._binaryPreview) {
      this._binaryPreview.classList.add('hidden');
    }
    this.container.style.display = '';
    this.editor.updateOptions({ readOnly: false });

    const language = this.getLanguage(path);
    this._setEditorContent(content, language);
  }

  getValue() {
    return this.editor ? this.editor.getValue() : '';
  }

  setValue(value) {
    if (this.editor) {
      this.editor.setValue(value);
    }
  }

  focus() {
    if (this.editor) this.editor.focus();
  }

  layout() {
    if (this.editor) this.editor.layout();
  }
}

export { Editor };
