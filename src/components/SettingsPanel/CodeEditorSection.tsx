import { useCallback, useEffect, useRef, useState } from 'react';
import Editor, { type Monaco } from '@monaco-editor/react';
import type * as monacoEditor from 'monaco-editor';
import { useThemeStore } from '@/store/useThemeStore';
import { useProjectFlowStore, useProjectStores } from '@/store/ProjectStoreContext';
import { parseMainFunction, generateMainFunctionTemplate, generatePortRoutingTemplate, parseReturnKeys } from '@/utils/functionParser';
import type { VariableType, GlobalVariable, ThreadVariable, ThreadOutVariable } from '@/types';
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
 * 根据环境变量列表、线程变量列表和线程输出变量列表生成沙箱 API 的类型声明字符串
 */
function buildSandboxDts(
  environmentVariables: GlobalVariable[],
  threadVariables: ThreadVariable[],
  threadOutVariables: ThreadOutVariable[]
): string {
  // 构建 env 对象的接口（只读环境变量）
  const envProps = environmentVariables
    .map((gv) => `  readonly ${gv.name}: ${variableTypeToTsType(gv.type)};`)
    .join('\n');

  // 构建 threadVars 对象的精确接口（线程变量）
  const threadVarProps = threadVariables
    .map((tv) => `  readonly ${tv.name}: ${variableTypeToTsType(tv.type)};`)
    .join('\n');

  // 构建 outVars 对象的精确接口（线程输出变量）
  const threadOutVarProps = threadOutVariables
    .map((tv) => `  readonly ${tv.name}: ${variableTypeToTsType(tv.type)};`)
    .join('\n');

  return `
declare const console: {
  log(...args: any[]): void;
  warn(...args: any[]): void;
  error(...args: any[]): void;
  info(...args: any[]): void;
};

/** 环境变量（只读，所有线程共享） */
declare const env: {
${envProps}
};

/** 线程变量池（通过 threadVars.xxx 读取） */
declare const threadVars: {
${threadVarProps}
};

/** 更新线程变量 */
declare function setVar(name: string, value: any): void;

/** 线程输出变量池（通过 outVars.xxx 读取） */
declare const outVars: {
${threadOutVarProps}
};

/** 更新线程输出变量 */
declare function setOutVar(name: string, value: any): void;

/** 端口路由枚举 */
declare const Port: {
  TOP_LEFT: "top-left";
  TOP: "top-center";
  TOP_CENTER: "top-center";
  TOP_RIGHT: "top-right";
  LEFT: "middle-left";
  MIDDLE_LEFT: "middle-left";
  RIGHT: "middle-right";
  MIDDLE_RIGHT: "middle-right";
  BOTTOM_LEFT: "bottom-left";
  BOTTOM: "bottom-center";
  BOTTOM_CENTER: "bottom-center";
  BOTTOM_RIGHT: "bottom-right";
};
`;
}

export default function CodeEditorSection({ nodeId, code }: Props) {
  const mode = useThemeStore((s) => s.mode);
  const { flowStore, paramsCacheStore } = useProjectStores();
  const updateNodeData = useProjectFlowStore((s) => s.updateNodeData);

  // 获取当前节点数据，用于输入变量提示
  const node = useProjectFlowStore(
    useCallback((s) => s.nodes.find((n) => n.id === nodeId), [nodeId]),
  );

  // 获取环境变量列表（用于类型声明注入和类型推断）
  const environmentVariables = useProjectFlowStore((s) => s.environmentVariables);

  // 获取当前节点所属 event-start 节点的线程变量（向上回溯查找）
  const ownerThreadVariables = useProjectFlowStore(
    useCallback(
      (s) => {
        const ownerEventStart = s.findOwnerEventStart(nodeId);
        return ownerEventStart?.data.threadVariables ?? [];
      },
      [nodeId],
    ),
  );

  // 获取当前节点所属 event-start 节点的线程输出变量（向上回溯查找）
  const ownerThreadOutVariables = useProjectFlowStore(
    useCallback(
      (s) => {
        const ownerEventStart = s.findOwnerEventStart(nodeId);
        return ownerEventStart?.data.threadOutVars ?? [];
      },
      [nodeId],
    ),
  );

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
        flowStore.getState().syncInputVariablesWithSignature(nodeId, signature.parameters);
        
        // 新增: 解析return语句并同步输出变量（传入环境变量和函数参数用于类型推断）
        const returnKeys = parseReturnKeys(code, flowStore.getState().environmentVariables, signature.parameters);
        if (returnKeys.length > 0) {
          flowStore.getState().syncOutputVariablesWithResult(nodeId, returnKeys);
        }

        // 更新参数缓存 Store
        const currentNode = flowStore.getState().nodes.find((n) => n.id === nodeId);
        if (currentNode) {
          paramsCacheStore.getState().setNodeCache(nodeId, {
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

  // 动态注入沙箱 API 的类型声明到 Monaco，使 env.xxx 有正确类型提示
  const extraLibDisposableRef = useRef<{ dispose: () => void } | null>(null);
  useEffect(() => {
    if (!monaco) return;

    // 清理上一次的声明
    extraLibDisposableRef.current?.dispose();

    const dts = buildSandboxDts(environmentVariables, ownerThreadVariables, ownerThreadOutVariables);
    extraLibDisposableRef.current =
      monaco.languages.typescript.javascriptDefaults.addExtraLib(
        dts,
        'ts:sandbox-globals.d.ts',
      );

    return () => {
      extraLibDisposableRef.current?.dispose();
      extraLibDisposableRef.current = null;
    };
  }, [monaco, environmentVariables, ownerThreadVariables, ownerThreadOutVariables]);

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

        // 1. 环境变量提示 env.xxx
        if (/(^|[^a-zA-Z0-9_])env\.$/.test(prefix)) {
          const environmentVariables = flowStore.getState().environmentVariables;

          environmentVariables.forEach((gv) => {
            suggestions.push({
              label: gv.name,
              kind: monaco.languages.CompletionItemKind.Variable,
              insertText: gv.name,
              detail: `Environment Variable (${gv.type})`,
              documentation: `Default: ${gv.defaultValue}`,
              range,
            });
          });
          return { suggestions };
        }

        // 2. console.xxx 成员提示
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

        // 3. 线程变量提示 threadVars.xxx
        if (/(^|[^a-zA-Z0-9_])threadVars\.$/.test(prefix)) {
          ownerThreadVariables.forEach((tv) => {
            const detail = tv.description || `Thread Variable (${tv.type})`;
            const documentation = tv.description
              ? `类型: ${tv.type}\nDefault: ${tv.defaultValue}`
              : `Default: ${tv.defaultValue}`;
            suggestions.push({
              label: tv.name,
              kind: monaco.languages.CompletionItemKind.Property,
              insertText: tv.name,
              detail,
              documentation,
              range,
            });
          });
          return { suggestions };
        }

        // 3.5. 线程输出变量提示 outVars.xxx
        if (/(^|[^a-zA-Z0-9_])outVars\.$/.test(prefix)) {
          ownerThreadOutVariables.forEach((tv) => {
            const detail = tv.description || `Thread Output Variable (${tv.type})`;
            const documentation = tv.description
              ? `类型: ${tv.type}\nDefault: ${tv.defaultValue}`
              : `Default: ${tv.defaultValue}`;
            suggestions.push({
              label: tv.name,
              kind: monaco.languages.CompletionItemKind.Property,
              insertText: tv.name,
              detail,
              documentation,
              range,
            });
          });
          return { suggestions };
        }

        // 4. Port.xxx 成员提示（所有节点类型）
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

        // 5. 根级提示
        if (!prefix.endsWith('.')) {
          // 输入变量
          node.data.inputVars?.forEach((iv) => {
            const detail = iv.description || `Input Variable (${iv.type})`;
            const documentation = iv.description
              ? `类型: ${iv.type}\nSource: ${iv.source.type}`
              : `Source: ${iv.source.type}`;
            suggestions.push({
              label: iv.name,
              kind: monaco.languages.CompletionItemKind.Variable,
              insertText: iv.name,
              detail,
              documentation,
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

          // 环境变量对象
          suggestions.push({
            label: 'env',
            kind: monaco.languages.CompletionItemKind.Class,
            insertText: 'env',
            detail: 'Environment Variables Object',
            documentation: '访问环境变量（只读），例如: env.variableName',
            range,
          });

          // 线程变量对象
          suggestions.push({
            label: 'threadVars',
            kind: monaco.languages.CompletionItemKind.Class,
            insertText: 'threadVars',
            detail: 'Thread Variables Object',
            documentation: '访问线程变量，例如: threadVars.variableName',
            range,
          });

          // 线程输出变量对象
          suggestions.push({
            label: 'outVars',
            kind: monaco.languages.CompletionItemKind.Class,
            insertText: 'outVars',
            detail: 'Thread Output Variables Object',
            documentation: '访问线程输出变量（只读），例如: outVars.result',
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
              label: 'setVar',
              kind: monaco.languages.CompletionItemKind.Function,
              insertText: 'setVar("${1:name}", ${2:value})',
              insertTextRules:
                monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
              detail: 'Update Thread Variable',
              documentation: 'setVar(name, value) - 更新线程变量',
              range,
            },
            {
              label: 'setOutVar',
              kind: monaco.languages.CompletionItemKind.Function,
              insertText: 'setOutVar("${1:name}", ${2:value})',
              insertTextRules:
                monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
              detail: 'Update Thread Output Variable',
              documentation: 'setOutVar(name, value) - 更新线程输出变量',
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
  }, [monaco, node, ownerThreadVariables, ownerThreadOutVariables]);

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
            // 禁用基于文档词汇的补全建议，避免 threadVars./env./Port. 时混入无关单词
            wordBasedSuggestions: 'off',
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

            // 禁用 TypeScript 语言服务的内置补全，完全依赖自定义 completion provider
            // 这样 threadVars./env./Port. 等上下文不会被内置补全混入无关建议
            monaco.languages.typescript.javascriptDefaults.setModeConfiguration({
              completionItems: false,
              hovers: true,
              documentSymbols: true,
              definitions: true,
              references: true,
              documentHighlights: true,
              rename: true,
              diagnostics: true,
              signatureHelp: true,
            });
          }}
        />
      </div>
    </div>
  );
}
