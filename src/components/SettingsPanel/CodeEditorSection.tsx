import { useCallback, useEffect, useRef, useState } from 'react';
import Editor, { type Monaco } from '@monaco-editor/react';
import type * as monacoEditor from 'monaco-editor';
import { useThemeStore } from '@/store/useThemeStore';
import { useFlowStore } from '@/store/useFlowStore';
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

export default function CodeEditorSection({ nodeId, code }: Props) {
  const mode = useThemeStore((s) => s.mode);
  const updateNodeData = useFlowStore((s) => s.updateNodeData);

  // 获取当前节点数据，用于输入变量提示
  const node = useFlowStore(
    useCallback((s) => s.nodes.find((n) => n.id === nodeId), [nodeId]),
  );

  const [monaco, setMonaco] = useState<Monaco | null>(null);
  const editorRef = useRef<monacoEditor.editor.IStandaloneCodeEditor | null>(null);
  const overflowDomRef = useRef<HTMLDivElement>(getOrCreateOverflowContainer());

  // 确保 overflow 容器拥有正确的 Monaco 主题类名，否则 suggest-widget 会丢失样式（背景透明、字体颜色错误等）
  useEffect(() => {
    if (overflowDomRef.current) {
      // monaco-editor 类确保基础样式生效
      // vs / vs-dark 确保主题变量生效
      const themeClass = mode === 'dark' ? 'vs-dark' : 'vs';
      overflowDomRef.current.className = `monaco-editor ${themeClass}`;
    }
  }, [mode]);

  const handleChange = useCallback(
    (value: string | undefined) => {
      updateNodeData(nodeId, { code: value ?? '' });
    },
    [nodeId, updateNodeData],
  );

  const handleEditorMount = useCallback(
    (editor: monacoEditor.editor.IStandaloneCodeEditor, monacoInstance: Monaco) => {
      editorRef.current = editor;
      setMonaco(monacoInstance);
    },
    [],
  );

  useEffect(() => {
    if (!monaco || !node) return;

    // 注册 provider，为每个 suggestion 添加 range 以确保正确定位
    const disposable = monaco.languages.registerCompletionItemProvider('javascript', {
      triggerCharacters: ['.'],
      provideCompletionItems: (
        model: monacoEditor.editor.ITextModel,
        position: monacoEditor.Position,
      ) => {
        const suggestions: monacoEditor.languages.CompletionItem[] = [];

        // 获取当前光标前的文本，判断上下文
        const lineContent = model.getLineContent(position.lineNumber);
        const prefix = lineContent.substring(0, position.column - 1);

        // 计算当前正在输入的单词范围，用于 suggest-widget 的正确定位
        const wordInfo = model.getWordUntilPosition(position);
        const range = new monaco.Range(
          position.lineNumber,
          wordInfo.startColumn,
          position.lineNumber,
          wordInfo.endColumn,
        );

        // 1. 全局变量提示 globals.xxx
        if (/(^|[^a-zA-Z0-9_])globals\.$/.test(prefix)) {
          const globalVariables = useFlowStore.getState().globalVariables;

          globalVariables.forEach((gv) => {
            suggestions.push({
              label: gv.name,
              kind: monaco.languages.CompletionItemKind.Variable,
              insertText: gv.name,
              detail: `Global Variable (${gv.type})`,
              documentation: `Default: ${gv.defaultValue}`,
              range,
            });
          });
          return { suggestions };
        }

        // 2. 根级提示
        if (!prefix.endsWith('.')) {
          // 输入变量
          node.data.inputVars?.forEach((iv) => {
            suggestions.push({
              label: iv.name,
              kind: monaco.languages.CompletionItemKind.Variable,
              insertText: iv.name,
              detail: `Input Variable (${iv.type})`,
              documentation: `Source: ${iv.source.type}`,
              range,
            });
          });

          // 全局变量对象
          suggestions.push({
            label: 'globals',
            kind: monaco.languages.CompletionItemKind.Class,
            insertText: 'globals',
            detail: 'Global Variables Object',
            documentation: 'Access global variables via globals.variableName',
            range,
          });

          // 沙箱 API
          suggestions.push(
            {
              label: 'setOutput',
              kind: monaco.languages.CompletionItemKind.Function,
              insertText: 'setOutput("${1:name}", ${2:value})',
              insertTextRules:
                monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
              detail: 'Set Output Variable',
              documentation:
                'setOutput(name, value) - Set a value for an output variable',
              range,
            },
            {
              label: 'setGlobal',
              kind: monaco.languages.CompletionItemKind.Function,
              insertText: 'setGlobal("${1:name}", ${2:value})',
              insertTextRules:
                monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
              detail: 'Update Global Variable',
              documentation: 'setGlobal(name, value) - Update a global variable value',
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
  }, [monaco, node]);

  return (
    <div className={styles.section}>
      <h3 className={styles.sectionTitle}>代码编辑器</h3>
      <div className={styles.editorWrapper}>
        <Editor
          height="240px"
          language="javascript"
          theme={mode === 'dark' ? 'vs-dark' : 'vs'}
          value={code}
          onChange={handleChange}
          onMount={handleEditorMount}
          options={{
            minimap: { enabled: false },
            fontSize: 13,
            lineNumbers: 'on',
            scrollBeyondLastLine: false,
            wordWrap: 'on',
            tabSize: 2,
            automaticLayout: true,
            padding: { top: 8 },
            fixedOverflowWidgets: true,
            suggestOnTriggerCharacters: true,
            overflowWidgetsDomNode: overflowDomRef.current,
          }}
        />
      </div>
    </div>
  );
}
