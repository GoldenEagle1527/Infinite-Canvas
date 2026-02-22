/**
 * Runtime Template Generator
 * 
 * 生成可嵌入到编译后的 .js 文件中的运行时 API 代码
 * 这些 API 支持：
 * - 停止信号检查
 * - Console 上下文追踪
 * - 节点生命周期 hook（IDE 内执行时注入，独立运行时静默）
 * - 日志函数
 * - 节点输出函数
 */

/**
 * 生成运行时 API 模板的 JavaScript 代码字符串
 * @returns 可直接嵌入到 JS 文件中的运行时 API 代码
 */
export function generateRuntimeTemplate(): string {
  return `
// ==================== IO & Variables ====================

const input = Object.freeze((() => {
  // 优先级1: 宿主注入（IDE 内执行时，由 runner 注入）
  if (typeof __inputParams__ !== "undefined") return __inputParams__;
  
  // 独立执行模式：从 defaults + CLI args 构建
  const params = Object.assign({}, __defaultInputParams__);
  
  // 优先级2: 命令行参数覆盖（--key=value 格式）
  if (typeof process !== "undefined" && process.argv) {
    for (const arg of process.argv.slice(2)) {
      const m = arg.match(/^--([^=]+)=(.*)$/);
      if (m) {
        const [, key, val] = m;
        params[key] = __tryParseValue__(val);
      }
    }
  }
  
  return params;
})());

/** 尝试将字符串值解析为适当的 JS 类型 */
function __tryParseValue__(val) {
  if (val === "true") return true;
  if (val === "false") return false;
  if (val === "null") return null;
  if (val === "undefined") return undefined;
  if (/^-?\d+(\.\d+)?$/.test(val)) return Number(val);
  try {
    const parsed = JSON.parse(val);
    if (typeof parsed === "object") return parsed;
  } catch {}
  return val;
}

const output = {};
const vars = new Map([]);

// ==================== End IO & Variables ====================

// ==================== Runtime API ====================
// 这些函数提供执行控制、日志和节点生命周期管理功能

// 停止信号标志
let __stopped__ = false;

// 当前节点上下文（用于 console 日志追踪）
let __currentNodeId__ = null;
let __currentNodeName__ = "";

/**
 * 检查是否收到停止信号
 * 如果已停止，抛出错误以中断执行
 */
function __checkStopped__() {
  if (__stopped__) {
    throw new Error("Execution stopped by user");
  }
}

/**
 * 更新当前节点上下文
 * 用于追踪 console 日志来源
 * @param {string|null} id - 节点 ID
 * @param {string} name - 节点名称
 */
function __updateConsoleContext__(id, name) {
  __currentNodeId__ = id;
  __currentNodeName__ = name || "";
}

/**
 * 节点开始执行 hook
 * 在 IDE 内执行时，外部可注入 __onNodeStart__ 函数
 * @param {string} id - 节点 ID
 * @param {string} label - 节点标签
 */
async function __nodeStart__(id, label) {
  if (typeof __onNodeStart__ === "function") {
    await __onNodeStart__(id, label);
  }
}

/**
 * 节点执行完成 hook
 * 在 IDE 内执行时，外部可注入 __onNodeComplete__ 函数
 * @param {string} id - 节点 ID
 */
function __nodeComplete__(id) {
  if (typeof __onNodeComplete__ === "function") {
    __onNodeComplete__(id);
  }
}

/**
 * 节点执行出错 hook
 * 在 IDE 内执行时，外部可注入 __onNodeError__ 函数
 * @param {string} id - 节点 ID
 */
function __nodeError__(id) {
  if (typeof __onNodeError__ === "function") {
    __onNodeError__(id);
  }
}

/**
 * 节点跳过 hook
 * 在 IDE 内执行时，外部可注入 __onNodeSkip__ 函数
 * @param {string} id - 节点 ID
 */
function __nodeSkip__(id) {
  if (typeof __onNodeSkip__ === "function") {
    __onNodeSkip__(id);
  }
}

/**
 * 日志函数
 * 在 IDE 内执行时，外部可注入 __onLog__ 函数
 * 独立运行时 fallback 到 console.log
 * @param {string} id - 节点 ID
 * @param {string} label - 节点标签
 * @param {string} level - 日志级别 (log/warn/error/info)
 * @param {any} msg - 日志消息
 * @param {boolean} isSystem - 是否为系统日志
 */
function __log__(id, label, level, msg, isSystem = false) {
  if (typeof __onLog__ === "function") {
    __onLog__(id, label, level, msg, isSystem);
  } else {
    // Fallback: 独立运行时使用 console
    const prefix = label ? \`[\${label}]\` : \`[Node:\${id}]\`;
    const timestamp = new Date().toISOString();
    const logMessage = \`[\${timestamp}] \${prefix} \${msg}\`;
    
    switch (level) {
      case "error":
        console.error(logMessage);
        break;
      case "warn":
        console.warn(logMessage);
        break;
      case "info":
        console.info(logMessage);
        break;
      default:
        console.log(logMessage);
    }
  }
}

/**
 * 节点输出函数
 * 在 IDE 内执行时，外部可注入 __onNodeOutput__ 函数
 * 独立运行时静默（不输出）
 * @param {string} id - 节点 ID
 * @param {any} output - 节点输出数据
 */
function __nodeOutput__(id, output) {
  if (typeof __onNodeOutput__ === "function") {
    __onNodeOutput__(id, output);
  }
  // 独立运行时静默，不做任何操作
}

/**
 * 流式写入函数
 * 向终端追加文本，不换行，不添加时间戳前缀
 * 适用于 LLM 流式输出等场景
 * @param {string} text - 要追加的文本
 */
function __streamWrite__(text) {
  if (typeof __onStreamWrite__ === "function") {
    __onStreamWrite__(__currentNodeId__, __currentNodeName__, text);
  } else {
    // 独立运行时 fallback：使用 process.stdout.write 不换行输出
    if (typeof process !== "undefined" && process.stdout) {
      process.stdout.write(text);
    }
  }
}

/**
 * 流式写入结束函数
 * 在终端中结束当前流式块，添加换行
 */
function __streamEnd__() {
  if (typeof __onStreamEnd__ === "function") {
    __onStreamEnd__(__currentNodeId__, __currentNodeName__);
  } else {
    // 独立运行时 fallback：输出换行符
    if (typeof process !== "undefined" && process.stdout) {
      process.stdout.write("\\n");
    }
  }
}

/**
 * 执行子工作流
 * 在 IDE 内执行时，由 runner 注入 __onExecuteSubflow__ 实现
 * 独立运行时，直接 require 并调用子工作流的 __main__
 *
 * @param {string} compiledFilePath - 子工作流编译产物的文件路径（相对路径）
 * @param {object} subInput - 传递给子工作流的输入参数
 * @returns {Promise<object>} 子工作流的 output 对象
 */
async function __executeSubflow__(compiledFilePath, subInput) {
  if (typeof __onExecuteSubflow__ === "function") {
    // IDE 内执行：通过 runner 注入的 hook 执行
    return await __onExecuteSubflow__(compiledFilePath, subInput);
  } else {
    // 独立运行模式：直接 require 子工作流并调用
    const __path__ = require("path");
    const __resolved__ = __path__.resolve(__dirname, compiledFilePath);
    delete require.cache[__resolved__]; // 清除缓存确保每次执行最新代码
    const __subflow__ = require(__resolved__);
    if (typeof __subflow__.__main__ === "function") {
      await __subflow__.__main__();
      return __subflow__.output || {};
    }
    throw new Error("子工作流未导出 __main__ 函数: " + compiledFilePath);
  }
}

// ==================== End Runtime API ====================
`.trim();
}
