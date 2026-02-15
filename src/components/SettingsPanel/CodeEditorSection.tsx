import { useCallback, useEffect, useRef, useState } from 'react';
import Editor, { type Monaco } from '@monaco-editor/react';
import type * as monacoEditor from 'monaco-editor';
import { useThemeStore } from '@/store/useThemeStore';
import { useFlowStore } from '@/store/useFlowStore';
import { useParamsCacheStore } from '@/store/useParamsCacheStore';
import { parseMainFunction, generateMainFunctionTemplate, generatePortRoutingTemplate, parseReturnKeys } from '@/utils/functionParser';
import type { VariableType, GlobalVariable } from '@/types';
import { PORT_ENUM } from '@/utils/nodeUtils';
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
 * 将 VariableType 映射为 TypeScript/JavaScript 类型字符串
 */
function variableTypeToTsType(type: VariableType): string {
  switch (type) {
    case 'number':  return 'number';
    case 'boolean': return 'boolean';
    case 'string':  return 'string';
    case 'array':   return 'any[]';
    case 'object':  return 'Record<string, any>';
    case 'map':     return 'Map<any, any>';
    case 'set':     return 'Set<any>';
    default:        return 'any';
  }
}

/**
 * 根据全局变量列表生成沙箱 API 的类型声明字符串
 */
function buildSandboxDts(globalVariables: GlobalVariable[]): string {
  // 构建 globals 对象的接口 - 使用严格的类型定义，不包含 setGlobal
  const globalsProps = globalVariables
    .map((gv) => `  readonly ${gv.name}: ${variableTypeToTsType(gv.type)};`)
    .join('\n');

  return `
/** 全局变量对象 - 只读访问，通过独立的 setGlobal() 函数更新 */
declare const globals: {
${globalsProps}
};

/** 更新全局变量的值（独立函数，不是 globals 的方法） */
declare function setGlobal(name: string, value: any): void;

/** 沙箱内的 console 对象 */
declare const console: {
  log(...args: any[]): void;
  warn(...args: any[]): void;
  error(...args: any[]): void;
  info(...args: any[]): void;
};
`;
}

export default function CodeEditorSection({ nodeId, code }: Props) {
  const mode = useThemeStore((s) => s.mode);
  const updateNodeData = useFlowStore((s) => s.updateNodeData);

  // 获取当前节点数据，用于输入变量提示
  const node = useFlowStore(
    useCallback((s) => s.nodes.find((n) => n.id === nodeId), [nodeId]),
  );

  // 获取全局变量列表（用于类型声明注入和类型推断）
  const globalVariables = useFlowStore((s) => s.globalVariables);

  const [monaco, setMonaco] = useState<Monaco | null>(null);
  const editorRef = useRef<monacoEditor.editor.IStandaloneCodeEditor | null>(null);
  const overflowDomRef = useRef<HTMLDivElement>(getOrCreateOverflowContainer());
  
  // 解析错误状态
  const [parseError, setParseError] = useState<string | null>(null);

  // 确保 overflow 容器拥有正确的 Monaco 主题类名，否则 suggest-widget 会丢失样式（背景透明、字体颜色错误等）
  useEffect(() => {
    if (overflowDomRef.current) {
      // monaco-editor 类确保基础样式生效
      // vs / vs-dark 确保主题变量生效
      const themeClass = mode === 'dark' ? 'vs-dark' : 'vs';
      overflowDomRef.current.className = `monaco-editor ${themeClass}`;
    }
  }, [mode]);

  // 防抖解析 - 代码变化时解析main函数并同步变量
  useEffect(() => {
    const timer = setTimeout(() => {
      if (!code) {
        setParseError('代码为空');
        return;
      }
      
      const signature = parseMainFunction(code);
      
      if (!signature.isValid) {
        setParseError(signature.error || '解析失败');
      } else {
        setParseError(null);
        // 更新函数签名缓存
        updateNodeData(nodeId, { functionSignature: signature });
        // 同步输入变量
        useFlowStore.getState().syncInputVariablesWithSignature(nodeId, signature.parameters);
        
        // 新增: 解析return语句并同步输出变量（传入全局变量和函数参数用于类型推断）
        const returnKeys = parseReturnKeys(code, useFlowStore.getState().globalVariables, signature.parameters);
        if (returnKeys.length > 0) {
          useFlowStore.getState().syncOutputVariablesWithResult(nodeId, returnKeys);
        }

        // 更新参数缓存 Store
        const currentNode = useFlowStore.getState().nodes.find((n) => n.id === nodeId);
        if (currentNode) {
          useParamsCacheStore.getState().setNodeCache(nodeId, {
            nodeId,
            label: currentNode.data.label,
            inputParams: signature.parameters,
            outputKeys: returnKeys,
            functionSignature: signature,
          });
        }
      }
    }, 500); // 500ms 防抖
    
    return () => clearTimeout(timer);
  }, [code, nodeId, updateNodeData]);

  // 动态注入沙箱 API 的类型声明到 Monaco，使 globals.xxx 有正确类型提示
  const extraLibDisposableRef = useRef<{ dispose: () => void } | null>(null);
  useEffect(() => {
    if (!monaco) return;

    // 清理上一次的声明
    extraLibDisposableRef.current?.dispose();

    const dts = buildSandboxDts(globalVariables);
    extraLibDisposableRef.current =
      monaco.languages.typescript.javascriptDefaults.addExtraLib(
        dts,
        'ts:sandbox-globals.d.ts',
      );

    return () => {
      extraLibDisposableRef.current?.dispose();
      extraLibDisposableRef.current = null;
    };
  }, [monaco, globalVariables]);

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
      
      // 添加格式化快捷键 (Shift+Alt+F 或 Ctrl+Shift+I)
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
  
  // 插入模板函数 - 接受模板类型参数
  const handleInsertTemplate = useCallback((templateType: 'basic' | 'port-routing') => {
    const template = templateType === 'port-routing'
      ? generatePortRoutingTemplate()
      : generateMainFunctionTemplate();
    updateNodeData(nodeId, { code: template });
  }, [nodeId, updateNodeData]);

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

        // 2. Port.xxx 成员提示（所有节点类型）
        if (/(^|[^a-zA-Z0-9_])Port\.$/.test(prefix)) {
          // 添加所有 Port 枚举成员
          Object.keys(PORT_ENUM).forEach((key) => {
            const value = PORT_ENUM[key as keyof typeof PORT_ENUM];
            suggestions.push({
              label: key,
              kind: monaco.languages.CompletionItemKind.EnumMember,
              insertText: key,
              detail: `"${value}"`,
              documentation: `输出端口: ${value}`,
              range,
            });
          });
          return { suggestions };
        }

        // 3. 根级提示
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

          // Port 对象提示（所有节点类型）
          suggestions.push({
            label: 'Port',
            kind: monaco.languages.CompletionItemKind.Enum,
            insertText: 'Port',
            detail: 'Output Port Enum',
            documentation: '输出端口枚举，用于端口路由\n可用端口: TOP_LEFT, TOP, TOP_RIGHT, LEFT, RIGHT, BOTTOM_LEFT, BOTTOM, BOTTOM_RIGHT',
            range,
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

          // main函数模板snippet
          suggestions.push({
            label: 'main',
            kind: monaco.languages.CompletionItemKind.Snippet,
            insertText: [
              'async function main(${1:input1} = ${2:""}, ${3:input2} = ${4:0}) {',
              '\t$0',
              '\treturn {',
              '\t\toutput1: value1',
              '\t};',
              '}'
            ].join('\n'),
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            detail: 'Async Main Function Template',
            documentation: '创建async main函数 - 必须定义,参数为输入变量,返回值为输出变量,支持await异步操作',
            range,
          });

          // 沙箱 API
          suggestions.push(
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

  // 判断是否需要显示模板按钮
  const shouldShowTemplateButton = !code || !parseError || parseError === '未找到有效的main函数声明';

  return (
    <div className={styles.section}>
      <h3 className={styles.sectionTitle}>代码编辑器</h3>
      
      {/* 解析错误提示 */}
      {parseError && (
        <div className={styles.parseError}>
          ⚠️ {parseError}
        </div>
      )}
      
      {/* 插入模板下拉选择 */}
      {shouldShowTemplateButton && (
        <div className={styles.templateSelector}>
          <select
            className={styles.templateDropdown}
            onChange={(e) => {
              if (e.target.value) {
                handleInsertTemplate(e.target.value as 'basic' | 'port-routing');
                e.target.value = ''; // 重置选择
              }
            }}
            defaultValue=""
          >
            <option value="" disabled>📝 选择模板插入</option>
            <option value="basic">基础模板 - 普通节点</option>
            <option value="port-routing">端口路由模板 - 条件分支</option>
          </select>
        </div>
      )}
      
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
            // 自动格式化配置
            formatOnPaste: true,
            formatOnType: true,
          }}
          beforeMount={(monaco) => {
            // 配置使用本地Monaco Editor而不是CDN
            monaco.languages.typescript.javascriptDefaults.setDiagnosticsOptions({
              noSemanticValidation: false,
              noSyntaxValidation: false,
            });
            
            // 配置JavaScript格式化选项
            monaco.languages.typescript.javascriptDefaults.setCompilerOptions({
              target: monaco.languages.typescript.ScriptTarget.ESNext,
              allowNonTsExtensions: true,
              moduleResolution: monaco.languages.typescript.ModuleResolutionKind.NodeJs,
              module: monaco.languages.typescript.ModuleKind.CommonJS,
              noEmit: true,
              esModuleInterop: true,
              allowJs: true,
            });
          }}
        />
      </div>
    </div>
  );
}
