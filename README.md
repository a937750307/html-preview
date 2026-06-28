# HTML 预览工具

一款基于 Web 的在线 HTML/CSS/JS 编辑器，支持多文件管理、代码高亮与实时预览。无需安装任何软件，打开浏览器即可编写和预览前端页面。

## 功能特性

- **代码编辑器** — 集成 Monaco Editor（VS Code 同款内核），支持 HTML、CSS、JavaScript 语法高亮、自动补全和代码折叠
- **实时预览** — 编辑代码时右侧预览区同步刷新，即时查看页面效果
- **多文件管理** — 左侧文件树支持创建、重命名、删除文件和文件夹，多标签页切换编辑
- **在线构建** — 内置 esbuild-wasm，支持在浏览器中编译打包 JavaScript，生成可部署的产物
- **导入导出** — 支持 ZIP 文件导入/导出项目，方便与他人分享或版本备份
- **暗色主题** — VS Code 暗色配色方案，适合长时间编码
- **响应式布局** — 工具栏、文件树、编辑器和预览区支持拖拽调整宽度

## 技术栈

| 类别 | 技术 |
|------|------|
| 构建工具 | Vite 5 |
| 代码编辑器 | Monaco Editor 0.47 |
| 在线编译 | esbuild-wasm |
| 文件打包 | JSZip |
| 部署方式 | 纯静态 SPA |

## 快速开始

```bash
# 安装依赖
npm install

# 启动开发服务器
npm run dev

# 构建生产版本
npm run build

# 预览生产构建
npm run preview
```

## 项目结构

```
html-preview/
├── index.html          # 应用入口 HTML
├── package.json        # 项目配置与依赖
├── vite.config.js      # Vite 构建配置
└── src/
    ├── main.js         # 应用入口，模块初始化与事件绑定
    ├── store.js        # 虚拟文件系统，内存文件管理
    ├── editor.js       # Monaco Editor 封装，多语言支持
    ├── preview.js      # 实时预览，iframe 渲染与资源注入
    ├── fileTree.js     # 文件目录树 UI 组件
    ├── fileTypes.js    # 文件类型检测与 MIME 映射
    ├── builder.js      # esbuild-wasm 编译与 ZIP 打包
    └── style.css       # 全局样式（暗色主题）
```

## 使用说明

1. 打开页面后，编辑器默认包含 `index.html`、`style.css` 和 `app.js` 三个示例文件
2. 在左侧文件树中点击 "+" 新建文件，右键文件可重命名或删除
3. 编辑代码时右侧预览区自动刷新（无需手动操作）
4. 点击工具栏「运行」按钮可在新窗口打开当前页面（Live Server 模式）
5. 点击「构建」按钮可编译打包项目并下载 ZIP 文件
6. 点击「导入」按钮可上传已有的 ZIP 项目包继续编辑

## 截图

![截图](screenshot.png)
