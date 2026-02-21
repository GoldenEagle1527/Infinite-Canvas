import { useCallback, useEffect, useRef, useState } from 'react';
import Editor, { type Monaco } from '@monaco-editor/react';
import type * as monacoEditor from 'monaco-editor';
import { useThemeStore } from '@/store/useThemeStore';
import { useProjectFlowStore } from '@/store/ProjectStoreContext';
import ConfirmDialog from '@/components/StartScreen/ConfirmDialog';
import styles from './SettingsPanel.module.css';

/**
 * 获取（或创建）一个挂载在 document.body 上的全局容器，
 * 用于 Monaco 的 overflowWidgetsDomNode，使 suggest-widget 等弹出层
 * 不受面板 backdrop-filter 层叠上下文的限制。
 */
function getOrCreateOverflowContainer(): HTMLDivElement {
  const id = '__monaco-overflow-widgets__';
  let el = document.getElementById(id) as HTMLDivElement | null;
  if (!el) {
    el = document.createElement('div');
    el.id = id;
    el.style.position = 'fixed';
    el.style.top = '0';
    el.style.left = '0';
    el.style.width = '0';
    el.style.height = '0';
    el.style.overflow = 'visible';
    el.style.zIndex = '10000';
    document.body.appendChild(el);
  }
  return el;
}

interface Props {
  nodeId: string;
  code: string;
}

/**
 * 根据 vars 数组生成类型声明字符串（用于 Monaco IntelliSense）
 */
function buildVarsDts(vars: Array<{ key: string; value: any }>): string {
  // 生成每个 var 的类型提示
  const varDescriptions = vars
    .map((v) => {
      let tsType = 'any';
      const val = v.value;
      if (typeof val === 'number') tsType = 'number';
      else if (typeof val === 'boolean') tsType = 'boolean';
      else if (typeof val === 'string') tsType = 'string';
      else if (Array.isArray(val)) tsType = 'any[]';
      else if (val && typeof val === 'object') tsType = 'Record<string, any>';
      
      return `  /** 变量: ${v.key} (${tsType}) */`;
    })
    .join('\n');

  return [
    '/** 全局变量 Map */',
    'declare const vars: {',
    '  /** 获取变量值 */',
    '  get(key: string): any;',
    '  /** 设置变量值 */',
    '  set(key: string, value: any): void;',
    '  /** 检查变量是否存在 */',
    '  has(key: string): boolean;',
    '  /** 删除变量 */',
    '  delete(key: string): boolean;',
    '  /** 清空所有变量 */',
    '  clear(): void;',
    '};',
    '',
    varDescriptions,
    '',
    'declare const console: {',
    '  log(...args: any[]): void;',
    '  warn(...args: any[]): void;',
    '  error(...args: any[]): void;',
    '  info(...args: any[]): void;',
    '};',
  ].join('\n');
}

/**
 * CodeEditorSection - 代码编辑器（适配新 JS 架构）
 * 
 * 核心变更：
 * - 移除 inputVars/outputVars 的解析和同步
 * - 提供 vars.get() 和 vars.set() 的智能提示
 * - 调用 flowStore.updateNodeData() 来触发 JS 文件更新
 */
export default function CodeEditorSection({ nodeId, code }: Props) {
  const { mode } = useThemeStore();
  const updateNodeData = useProjectFlowStore((s) => s.updateNodeData);
  const flushNodeCodeToFile = useProjectFlowStore((s) => s.flushNodeCodeToFile);
  const vars = useProjectFlowStore((s) => s.vars);

  const [monaco, setMonaco] = useState<Monaco | null>(null);
  const editorRef = useRef<monacoEditor.editor.IStandaloneCodeEditor | null>(null);
  const overflowDomRef = useRef<HTMLDivElement>(getOrCreateOverflowContainer());
  
  // 确认对话框状态
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [pendingTemplate, setPendingTemplate] = useState<{
    template: string;
    nodeName: string;
  } | null>(null);

  useEffect(() => {
    if (overflowDomRef.current) {
      const themeClass = mode === 'dark' ? 'vs-dark' : 'vs';
      overflowDomRef.current.className = `monaco-editor ${themeClass}`;
    }
  }, [mode]);


  // 动态注入 vars API 的类型声明到 Monaco
  const extraLibDisposableRef = useRef<{ dispose: () => void } | null>(null);
  useEffect(() => {
    if (!monaco) return;

    extraLibDisposableRef.current?.dispose();

    const dts = buildVarsDts(vars);
    extraLibDisposableRef.current =
      monaco.languages.typescript.javascriptDefaults.addExtraLib(
        dts,
        'ts:vars-globals.d.ts',
      );

    return () => {
      extraLibDisposableRef.current?.dispose();
      extraLibDisposableRef.current = null;
    };
  }, [monaco, vars]);

  const handleChange = useCallback(
    (value: string | undefined) => {
      updateNodeData(nodeId, { code: value ?? '' });
    },
    [nodeId, updateNodeData],
  );

  // 保存 flushNodeCodeToFile 的最新引用，避免 onDidBlurEditorWidget 闭包过期
  const flushRef = useRef(flushNodeCodeToFile);
  flushRef.current = flushNodeCodeToFile;
  const nodeIdRef = useRef(nodeId);
  nodeIdRef.current = nodeId;

  const handleEditorMount = useCallback(
    (editor: monacoEditor.editor.IStandaloneCodeEditor, monacoInstance: Monaco) => {
      editorRef.current = editor;
      setMonaco(monacoInstance);

      // 编辑器失去焦点时，将代码同步到 JS 文件
      editor.onDidBlurEditorText(() => {
        flushRef.current(nodeIdRef.current);
      });

      editor.addAction({
        id: 'format-document',
        label: '格式化文档',
        keybindings: [
          monacoInstance.KeyMod.Shift | monacoInstance.KeyMod.Alt | monacoInstance.KeyCode.KeyF,
        ],
        run: (ed) => {
          ed.getAction('editor.action.formatDocument')?.run();
        },
      });
    },
    [],
  );

  const handleInsertTemplate = useCallback((templateType: 'basic' | 'port-routing' | 'sleep' | 'for-loop' | 'while-loop') => {
    let template: string;
    let nodeName: string;

    if (templateType === 'port-routing') {
      template = `  // 端口路由示例
  const __ports__ = ["success", "fail"];
  
  const condition = vars.get("someCondition");
  
  if (condition) {
    return { __port__: "success" };
  } else {
    return { __port__: "fail" };
  }`;
      nodeName = '端口路由';
    } else if (templateType === 'sleep') {
      template = `  // 等待指定时间（毫秒）
  const delay = vars.get("delay") || 1000;
  await new Promise(resolve => setTimeout(resolve, delay));
  
  console.log(\`已等待 \${delay}ms\`);`;
      nodeName = '睡眠';
    } else if (templateType === 'for-loop') {
      template = `  // 计数循环示例
  const __ports__ = ["loop", "exit"];
  
  let counter = vars.get("counter") || 0;
  const maxCount = vars.get("maxCount") || 10;
  
  if (counter < maxCount) {
    vars.set("counter", counter + 1);
    console.log(\`循环次数: \${counter + 1}\`);
    return { __port__: "loop" };
  } else {
    vars.set("counter", 0); // 重置计数器
    console.log("循环结束");
    return { __port__: "exit" };
  }`;
      nodeName = '计数循环';
    } else if (templateType === 'while-loop') {
      template = `  // 条件循环示例
  const __ports__ = ["loop", "exit"];
  
  const condition = vars.get("loopCondition");
  
  if (condition) {
    console.log("继续循环");
    // 在这里处理逻辑
    return { __port__: "loop" };
  } else {
    console.log("退出循环");
    return { __port__: "exit" };
  }`;
      nodeName = '条件循环';
    } else {
      template = `  // 在这里编写代码
  // 读取变量: const value = vars.get("key");
  // 写入变量: vars.set("key", value);
  
  console.log("节点执行");
  
  // 返回值示例（可选）:
  // return { data: "some result" };`;
      nodeName = '基础模板';
    }
    
    // 如果已有代码，显示自定义确认对话框
    if (code && code.trim().length > 0) {
      setPendingTemplate({ template, nodeName });
      setShowConfirmDialog(true);
    } else {
      // 没有代码，直接插入
      updateNodeData(nodeId, { code: template, label: nodeName });
    }
  }, [nodeId, updateNodeData, code]);

  // 确认插入模板
  const handleConfirmInsert = useCallback(() => {
    if (pendingTemplate) {
      updateNodeData(nodeId, {
        code: pendingTemplate.template,
        label: pendingTemplate.nodeName
      });
    }
    setShowConfirmDialog(false);
    setPendingTemplate(null);
  }, [pendingTemplate, nodeId, updateNodeData]);

  // 取消插入模板
  const handleCancelInsert = useCallback(() => {
    setShowConfirmDialog(false);
    setPendingTemplate(null);
  }, []);

  const handleTemplateChange = useCallback((e: React.ChangeEvent<HTMLSelectElement>) => {
    const value = e.target.value;
    if (value === 'basic' || value === 'port-routing' || value === 'sleep' || value === 'for-loop' || value === 'while-loop') {
      handleInsertTemplate(value as 'basic' | 'port-routing' | 'sleep' | 'for-loop' | 'while-loop');
    }
    // 重置选择器到默认值
    e.target.value = '';
  }, [handleInsertTemplate]);

  // 自定义智能提示
  useEffect(() => {
    if (!monaco) return;

    const disposable = monaco.languages.registerCompletionItemProvider('javascript', {
      triggerCharacters: ['.', '"', "'"],
      provideCompletionItems: (
        model: monacoEditor.editor.ITextModel,
        position: monacoEditor.Position,
      ) => {
        const suggestions: monacoEditor.languages.CompletionItem[] = [];

        const lineContent = model.getLineContent(position.lineNumber);
        const prefix = lineContent.substring(0, position.column - 1);

        const wordInfo = model.getWordUntilPosition(position);
        const range = new monaco.Range(
          position.lineNumber,
          wordInfo.startColumn,
          position.lineNumber,
          wordInfo.endColumn,
        );

        // 1. vars.xxx 成员提示
        if (/(^|[^a-zA-Z0-9_])vars\.$/.test(prefix)) {
          const varsMethods = [
            { name: 'get', detail: 'vars.get(key)', doc: '获取变量值' },
            { name: 'set', detail: 'vars.set(key, value)', doc: '设置变量值' },
            { name: 'has', detail: 'vars.has(key)', doc: '检查变量是否存在' },
            { name: 'delete', detail: 'vars.delete(key)', doc: '删除变量' },
            { name: 'clear', detail: 'vars.clear()', doc: '清空所有变量' },
          ];
          varsMethods.forEach((m) => {
            suggestions.push({
              label: m.name,
              kind: monaco.languages.CompletionItemKind.Method,
              insertText: m.name,
              detail: m.detail,
              documentation: m.doc,
              range,
            });
          });
          return { suggestions };
        }

        // 2. vars.get("xxx") - 提示现有变量的 key
        if (/(^|[^a-zA-Z0-9_])vars\.get\s*\(\s*["']$/.test(prefix)) {
          vars.forEach((v) => {
            suggestions.push({
              label: v.key,
              kind: monaco.languages.CompletionItemKind.Variable,
              insertText: v.key,
              detail: `变量: ${v.key}`,
              documentation: `当前值: ${JSON.stringify(v.value)}`,
              range,
            });
          });
          return { suggestions };
        }

        // 3. vars.set("xxx", ...) - 提示现有变量的 key
        if (/(^|[^a-zA-Z0-9_])vars\.set\s*\(\s*["']$/.test(prefix)) {
          vars.forEach((v) => {
            suggestions.push({
              label: v.key,
              kind: monaco.languages.CompletionItemKind.Variable,
              insertText: v.key,
              detail: `变量: ${v.key}`,
              documentation: `当前值: ${JSON.stringify(v.value)}`,
              range,
            });
          });
          return { suggestions };
        }

        // 4. console.xxx 成员提示
        if (/(^|[^a-zA-Z0-9_])console\.$/.test(prefix)) {
          const consoleMethods = [
            { name: 'log', detail: 'console.log(...args)', doc: '输出普通日志' },
            { name: 'warn', detail: 'console.warn(...args)', doc: '输出警告日志' },
            { name: 'error', detail: 'console.error(...args)', doc: '输出错误日志' },
            { name: 'info', detail: 'console.info(...args)', doc: '输出信息日志' },
          ];
          consoleMethods.forEach((m) => {
            suggestions.push({
              label: m.name,
              kind: monaco.languages.CompletionItemKind.Method,
              insertText: m.name,
              detail: m.detail,
              documentation: m.doc,
              range,
            });
          });
          return { suggestions };
        }

        // 5. 根级提示
        if (!prefix.endsWith('.')) {
          suggestions.push(
            {
              label: 'vars',
              kind: monaco.languages.CompletionItemKind.Class,
              insertText: 'vars',
              detail: 'Global Variables Map',
              documentation: '访问全局变量池，例如: vars.get("key") 或 vars.set("key", value)',
              range,
            },
            {
              label: 'vars.get',
              kind: monaco.languages.CompletionItemKind.Function,
              insertText: 'vars.get("${1:key}")',
              insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
              detail: 'Get Variable Value',
              documentation: 'vars.get(key) - 获取变量值',
              range,
            },
            {
              label: 'vars.set',
              kind: monaco.languages.CompletionItemKind.Function,
              insertText: 'vars.set("${1:key}", ${2:value})',
              insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
              detail: 'Set Variable Value',
              documentation: 'vars.set(key, value) - 设置变量值',
              range,
            },
            {
              label: 'console',
              kind: monaco.languages.CompletionItemKind.Module,
              insertText: 'console',
              detail: 'Console API',
              documentation: 'console.log, console.warn, console.error',
              range,
            },
          );
        }

        return { suggestions };
      },
    });

    return () => {
      disposable.dispose();
    };
  }, [monaco, vars]);

  return (
    <div className={styles.section}>
      <h3 className={styles.sectionTitle}>代码编辑器</h3>

      <div className={styles.templateSelector}>
        <select
          className={styles.select}
          onChange={handleTemplateChange}
          value=""
        >
          <option value="" disabled>插入模板...</option>
          <option value="basic">📄 基础模板</option>
          <option value="port-routing">🔀 端口路由</option>
          <option value="for-loop">🔄 计数循环</option>
          <option value="while-loop">🔁 条件循环</option>
          <option value="sleep">⏱️ 睡眠</option>
        </select>
      </div>

      <div className={styles.editorContainer}>
        <Editor
          height="400px"
          language="javascript"
          theme={mode === 'dark' ? 'vs-dark' : 'vs'}
          value={code}
          onChange={handleChange}
          onMount={handleEditorMount}
          options={{
            minimap: { enabled: false },
            fontSize: 14,
            lineNumbers: 'on',
            scrollBeyondLastLine: false,
            automaticLayout: true,
            tabSize: 2,
            formatOnPaste: true,
            formatOnType: true,
            contextmenu: true,
            fixedOverflowWidgets: true,
            overflowWidgetsDomNode: overflowDomRef.current,
            wordBasedSuggestions: 'off',
            suggest: {
              filterGraceful: true,
              showWords: false,
            },
            lineNumbersMinChars: 3,
            glyphMargin: false,
            overviewRulerBorder: false,
            hideCursorInOverviewRuler: true,
          }}
        />
      </div>
      <div className={styles.helpText}>
        <p>支持 await 异步操作。使用 <code>vars.get("key")</code> 读取变量，<code>vars.set("key", value)</code> 写入变量。</p>
        <p>使用 <code>__port__</code> 和 <code>__ports__</code> 字段实现动态端口路由。</p>
      </div>

      {/* 自定义确认对话框 */}
      {showConfirmDialog && pendingTemplate && (
        <ConfirmDialog
          title="替换代码确认"
          message={`当前代码将被替换为"${pendingTemplate.nodeName}"模板。是否继续？`}
          confirmText="继续"
          cancelText="取消"
          onConfirm={handleConfirmInsert}
          onCancel={handleCancelInsert}
        />
      )}
    </div>
  );
}
