import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';

interface ImageState {
  zoom: number;
  scrollX: number;
  scrollY: number;
}

interface StateStore {
  [filePath: string]: ImageState;
}

class ImageViewerProvider implements vscode.CustomReadonlyEditorProvider {
  private storeFile: string;
  private store: StateStore;

  constructor(context: vscode.ExtensionContext) {
    this.storeFile = path.join(context.globalStorageUri.fsPath, 'image-states.json');
    this.store = this.loadStore();
  }

  private loadStore(): StateStore {
    try {
      if (fs.existsSync(this.storeFile)) {
        return JSON.parse(fs.readFileSync(this.storeFile, 'utf-8'));
      }
    } catch {}
    return {};
  }

  private saveStore(): void {
    try {
      const dir = path.dirname(this.storeFile);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.storeFile, JSON.stringify(this.store, null, 2));
    } catch (e) {
      console.error('Failed to save image state:', e);
    }
  }

  openCustomDocument(uri: vscode.Uri): vscode.CustomDocument {
    return { uri, dispose() {} };
  }

  resolveCustomEditor(
    document: vscode.CustomDocument,
    webviewPanel: vscode.WebviewPanel
  ): void {
    webviewPanel.webview.options = { enableScripts: true };

    const imageUri = webviewPanel.webview.asWebviewUri(document.uri);
    const fileKey = document.uri.fsPath;
    const savedState = this.store[fileKey];

    webviewPanel.webview.html = this.getHtml(imageUri.toString(), savedState);

    webviewPanel.webview.onDidReceiveMessage((msg) => {
      if (msg.type === 'saveState') {
        this.store[fileKey] = {
          zoom: msg.zoom,
          scrollX: msg.scrollX,
          scrollY: msg.scrollY,
        };
        this.saveStore();
      }
    });
  }

  private getHtml(imageSrc: string, state?: ImageState): string {
    const zoom = state?.zoom ?? 0;
    const scrollX = state?.scrollX ?? 0;
    const scrollY = state?.scrollY ?? 0;
    const hasState = state ? 'true' : 'false';

    return /*html*/ `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body {
    width: 100%; height: 100%;
    overflow: hidden;
    background: var(--vscode-editor-background);
    user-select: none;
    cursor: default;
  }
  #viewport {
    position: absolute;
    top: 0; left: 0; right: 0; bottom: 0;
    overflow: auto;
  }
  #content {
    display: block;
    margin: auto;
  }
  #image {
    display: block;
    transform-origin: 0 0;
  }
  #info {
    position: fixed;
    bottom: 8px;
    right: 12px;
    color: var(--vscode-descriptionForeground);
    font-family: var(--vscode-font-family);
    font-size: 12px;
    pointer-events: none;
    opacity: 0.8;
    z-index: 10;
  }
</style>
</head>
<body>
  <div id="viewport">
    <div id="content">
      <img id="image" src="${imageSrc}" />
    </div>
  </div>
  <div id="info"></div>
<script>
(function() {
  const vscode = acquireVsCodeApi();
  const vp = document.getElementById('viewport');
  const content = document.getElementById('content');
  const image = document.getElementById('image');
  const info = document.getElementById('info');

  let zoom = ${zoom};
  let saveTimer = null;

  function applyZoom() {
    const imgW = image.naturalWidth * zoom;
    const imgH = image.naturalHeight * zoom;
    const vpW = vp.clientWidth;
    const vpH = vp.clientHeight;
    image.style.transform = 'scale(' + zoom + ')';
    content.style.width = imgW + 'px';
    content.style.height = imgH + 'px';
    content.style.marginLeft = (imgW < vpW ? (vpW - imgW) / 2 : 0) + 'px';
    content.style.marginTop = (imgH < vpH ? (vpH - imgH) / 2 : 0) + 'px';
    info.textContent = Math.round(zoom * 100) + '%';
  }

  function scheduleSave() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      vscode.postMessage({
        type: 'saveState',
        zoom: zoom,
        scrollX: vp.scrollLeft,
        scrollY: vp.scrollTop,
      });
    }, 300);
  }

  image.addEventListener('load', () => {
    if (${hasState}) {
      applyZoom();
      setTimeout(() => {
        vp.scrollLeft = ${scrollX};
        vp.scrollTop = ${scrollY};
      }, 50);
    } else {
      const vw = vp.clientWidth;
      const vh = vp.clientHeight;
      const iw = image.naturalWidth;
      const ih = image.naturalHeight;
      zoom = Math.min(vw / iw, vh / ih, 1);
      applyZoom();
    }
  });

  vp.addEventListener('scroll', () => {
    scheduleSave();
  });

  function zoomAt(e, factor) {
    const oldZoom = zoom;
    zoom = Math.min(Math.max(zoom * factor, 0.01), 100);
    const imgX = (e.clientX + vp.scrollLeft) / oldZoom;
    const imgY = (e.clientY + vp.scrollTop) / oldZoom;
    applyZoom();
    setTimeout(() => {
      vp.scrollLeft = imgX * zoom - e.clientX;
      vp.scrollTop = imgY * zoom - e.clientY;
    }, 0);
    scheduleSave();
  }

  document.addEventListener('click', (e) => {
    zoomAt(e, 1.3);
  });

  document.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    zoomAt(e, 1 / 1.3);
  });

  document.addEventListener('keydown', (e) => {
    const cx = vp.clientWidth / 2;
    const cy = vp.clientHeight / 2;
    const oldZoom = zoom;

    if (e.key === '+' || e.key === '=') {
      zoom = Math.min(zoom * 1.2, 100);
    } else if (e.key === '-') {
      zoom = Math.max(zoom / 1.2, 0.01);
    } else if (e.key === '0') {
      zoom = 1;
    } else {
      return;
    }

    const imgX = (cx + vp.scrollLeft) / oldZoom;
    const imgY = (cy + vp.scrollTop) / oldZoom;
    applyZoom();
    setTimeout(() => {
      vp.scrollLeft = imgX * zoom - cx;
      vp.scrollTop = imgY * zoom - cy;
    }, 0);
    scheduleSave();
  });
})();
</script>
</body>
</html>`;
  }
}

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(
      'imageViewerState.imageViewer',
      new ImageViewerProvider(context),
      { webviewOptions: { retainContextWhenHidden: true } }
    )
  );
}

export function deactivate() {}
