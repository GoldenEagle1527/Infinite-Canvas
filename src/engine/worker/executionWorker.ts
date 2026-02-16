/**
 * Web Worker 执行器
 * 
 * 在独立线程中执行一条从 event-start 开始的执行链。
 * 通过 postMessage 与主线程通信：
 *   - 接收: WorkerInMessage (start | stop)
 *   - 发送: WorkerOutMessage (node-status | log | node-output | var-update | completed | error)
 * 
 * 注意：此文件运行在 Web Worker 上下文中，不能使用 DOM API、Zustand store 或路径别名。
 */

// ─── 类型定义（内联，因为 Worker 不能使用 @/ 别名） ────────────

interface FlowNodeData {
  label: string;
  inputVars: InputVariable[];
  outputVars: OutputVariable[];
  code: string;
  nodeType: 'event-start' | 'beacon' | 'flashback' | 'normal';
  executionStatus: string;
  beaconConfig?: { maxHits: number };
  flashbackConfig?: {
    targetSource: { type: 'static'; beaconNodeId: string } | { type: 'dynamic'; nodeId: string; variableName: string };
    maxJumps: number;
  };
  threadVariables?: ThreadVariable[];
}

interface FlowNode {
  id: string;
  data: FlowNodeData;
  [key: string]: any;
}

interface FlowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  data?: { isFlashbackLink?: boolean };
  [key: string]: any;
}

interface InputVariable {
  id: string;
  name: string;
  type: string;
  source: 
    | { type: 'manual'; value: string }
    | { type: 'upstream'; nodeId: string; variableName: string }
    | { type: 'env'; variableName: string }
    | { type: 'threadVar'; variableName: string };
}

interface OutputVariable {
  id: string;
  name: string;
  type: string;
  description?: string;
}

interface ThreadVariable {
  id: string;
  name: string;
  type: string;
  defaultValue: string;
}

// Worker 消息类型
interface WorkerStartPayload {
  threadId: string;
  startNodeId: string;
  startNodeName: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  envVars: Record<string, any>;
  threadVars: Record<string, any>;
}

// ─── Port 枚举（内联） ────────────

const PORT_ENUM = {
  TOP_LEFT: "top-left",
  TOP: "top-center",
  TOP_CENTER: "top-center",
  TOP_RIGHT: "top-right",
  LEFT: "middle-left",
  MIDDLE_LEFT: "middle-left",
  RIGHT: "middle-right",
  MIDDLE_RIGHT: "middle-right",
  BOTTOM_LEFT: "bottom-left",
  BOTTOM: "bottom-center",
  BOTTOM_CENTER: "bottom-center",
  BOTTOM_RIGHT: "bottom-right",
} as const;

const VALID_HANDLE_IDS = new Set([
  "top-left", "top-center", "top-right",
  "middle-left", "middle-right",
  "bottom-left", "bottom-center", "bottom-right",
]);

function normalizeHandleId(value: string): string | null {
  const normalized = value.trim().toLowerCase();
  if (VALID_HANDLE_IDS.has(normalized)) return normalized;
  const parts = normalized.split("-");
  if (parts.length === 2) {
    const swapped = `${parts[1]}-${parts[0]}`;
    if (VALID_HANDLE_IDS.has(swapped)) return swapped;
  }
  return null;
}

// ─── 自定义信号类 ────────────

class NodeExecutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NodeExecutionError';
  }
}

class FlashbackSignal {
  readonly isFlashbackSignal = true;
  constructor(public readonly targetBeaconId: string) {}
}

function isFlashbackSignal(value: unknown): value is FlashbackSignal {
  return typeof value === 'object' && value !== null && (value as any).isFlashbackSignal === true;
}

// ─── 全局状态（Worker 内部） ────────────

const MAX_TOTAL_STEPS = 10000;
let threadId = '';
let stopped = false;
let totalStepCount = 0;

// 执行上下文
const nodeOutputs: Record<string, Record<string, any>> = {};
let envVars: Record<string, any> = {};
let threadVars: Record<string, any> = {};
const beaconHitCounts: Record<string, number> = {};
const flashbackJumpCounts: Record<string, number> = {};
let reachableNodeIds = new Set<string>();

// ─── 与主线程通信 ────────────

function sendMessage(type: string, payload: any) {
  self.postMessage({ type, threadId, payload });
}

function sendNodeStatus(nodeId: string, status: string) {
  sendMessage('node-status', { nodeId, status });
}

function sendLog(nodeId: string, nodeName: string, level: string, message: string) {
  sendMessage('log', {
    timestamp: Date.now(),
    nodeId,
    nodeName,
    level,
    message,
    threadId,
    startNodeName: '',  // 将在主线程补充
  });
}

function sendNodeOutput(nodeId: string, outputs: Record<string, any>) {
  sendMessage('node-output', { nodeId, outputs });
}

function sendVarUpdate(name: string, value: any) {
  sendMessage('var-update', { name, value });
}

// ─── 图遍历 ────────────

function getDownstreamNodes(
  nodeId: string,
  edges: FlowEdge[],
  nodes: FlowNode[],
  sourceHandleId?: string,
): FlowNode[] {
  const outEdges = edges.filter((e) => {
    if (e.source !== nodeId) return false;
    if (e.data?.isFlashbackLink) return false;
    if (sourceHandleId !== undefined && e.sourceHandle !== sourceHandleId) return false;
    return true;
  });
  const downstream: FlowNode[] = [];
  for (const edge of outEdges) {
    const targetNode = nodes.find((n) => n.id === edge.target);
    if (targetNode) downstream.push(targetNode);
  }
  return downstream;
}

/**
 * 计算从指定节点可达的所有下游节点ID集合（不跟随闪回连线）
 */
function computeReachableNodes(startNodeId: string, edges: FlowEdge[]): Set<string> {
  const visited = new Set<string>();
  const queue = [startNodeId];
  
  while (queue.length > 0) {
    const nodeId = queue.shift()!;
    if (visited.has(nodeId)) continue;
    visited.add(nodeId);
    
    // 获取所有非闪回连线的下游节点
    const outEdges = edges.filter((e) => e.source === nodeId && !e.data?.isFlashbackLink);
    for (const edge of outEdges) {
      if (!visited.has(edge.target)) {
        queue.push(edge.target);
      }
    }
  }
  
  return visited;
}

// ─── 沙箱执行 ────────────

interface SandboxResult {
  outputs: Record<string, any>;
  logs: string[];
  varUpdates: Record<string, any>;
}

async function executeInSandbox(
  code: string,
  inputVars: Record<string, any>,
  envSnapshot: Record<string, any>,
  threadVarsSnapshot: Record<string, any>,
  onLog?: (message: string) => void,
): Promise<SandboxResult> {
  const logs: string[] = [];
  let outputs: Record<string, any> = {};
  const varUpdates: Record<string, any> = {};

  const sandboxConsole = {
    log: (...args: any[]) => { const m = args.map(String).join(' '); logs.push(m); onLog?.(m); },
    warn: (...args: any[]) => { const m = '[WARN] ' + args.map(String).join(' '); logs.push(m); onLog?.(m); },
    error: (...args: any[]) => { const m = '[ERROR] ' + args.map(String).join(' '); logs.push(m); onLog?.(m); },
    info: (...args: any[]) => { const m = '[INFO] ' + args.map(String).join(' '); logs.push(m); onLog?.(m); },
  };

  const envProxy = Object.freeze({ ...envSnapshot });
  const threadVarsLocal = { ...threadVarsSnapshot };
  const threadVarsProxy = new Proxy(threadVarsLocal, {
    get(target, prop) {
      if (prop === 'setVar') {
        throw new Error('❌ 使用错误: threadVars.setVar 不存在\n✅ 正确用法: setVar("变量名", 值)');
      }
      return target[prop as keyof typeof target];
    },
    set(_target, prop, _value) {
      throw new Error(`❌ 不能直接赋值 threadVars.${String(prop)}\n✅ 正确用法: setVar("${String(prop)}", 值)`);
    },
  });

  const setVarFn = (name: string, value: any) => {
    threadVarsLocal[name] = value;
    varUpdates[name] = value;
  };

  try {
    // eslint-disable-next-line no-new-func
    const wrapperFn = new Function(
      'console', 'env', 'threadVars', 'setVar', 'Port',
      `${code}\nif (typeof main !== 'function') { throw new Error('代码中必须定义 main 函数'); }\nreturn main;`,
    );
    const mainFn = wrapperFn(sandboxConsole, envProxy, threadVarsProxy, setVarFn, PORT_ENUM);
    const paramValues = Object.values(inputVars);
    const result = await mainFn(...paramValues);

    if (result !== undefined && result !== null && typeof result === 'object') {
      outputs = { ...result };
    } else if (result !== undefined && result !== null) {
      outputs = { result };
    }
  } catch (error) {
    throw error;
  }

  return { outputs, logs, varUpdates };
}

// ─── 端口路由 ────────────

interface PortRouteResult {
  targetPort: string | null;
  cleanOutputs: Record<string, any>;
}

function extractPortFromResult(outputs: Record<string, any>, nodeLabel: string): PortRouteResult {
  if (outputs && typeof outputs === 'object' && '__port__' in outputs) {
    const rawPort = outputs.__port__;
    const targetPort = normalizeHandleId(String(rawPort));
    if (!targetPort) {
      const validPorts = Object.entries(PORT_ENUM)
        .map(([key, val]) => `Port.${key} ("${val}")`)
        .join(', ');
      throw new Error(
        `节点 "${nodeLabel}" 的 __port__ 值无效: "${rawPort}"\n有效的端口名: ${validPorts}`
      );
    }
    const { __port__, ...cleanOutputs } = outputs;
    return { targetPort, cleanOutputs };
  }
  return { targetPort: null, cleanOutputs: outputs };
}

async function executePortRoute(
  nodeId: string,
  targetPort: string,
  edges: FlowEdge[],
  nodes: FlowNode[],
  nodeLabel: string,
): Promise<void> {
  const downstream = getDownstreamNodes(nodeId, edges, nodes, targetPort);
  
  if (downstream.length === 0) {
    sendLog(nodeId, nodeLabel, 'warn', `端口 "${targetPort}" 没有连接下游节点`);
  } else {
    sendLog(nodeId, nodeLabel, 'info', `端口路由: ${targetPort}`);
  }
  
  // 标记其他端口下游为 skipped
  const allConnectedEdges = edges.filter((e) => e.source === nodeId);
  const otherHandleIds = [
    ...new Set(allConnectedEdges.map((e) => e.sourceHandle).filter((h): h is string => !!h && h !== targetPort)),
  ];
  for (const handleId of otherHandleIds) {
    const skippedNodes = getDownstreamNodes(nodeId, edges, nodes, handleId);
    for (const sn of skippedNodes) {
      sendNodeStatus(sn.id, 'skipped');
    }
  }
  
  for (const next of downstream) {
    if (stopped) return;
    await executeNode(next.id, nodes, edges);
  }
}

// ─── 输入变量解析 ────────────

function resolveInputVariables(inputVars: InputVariable[]): Record<string, any> {
  const resolved: Record<string, any> = {};
  for (const iv of inputVars) {
    switch (iv.source.type) {
      case 'manual':
        try { resolved[iv.name] = JSON.parse(iv.source.value); }
        catch { resolved[iv.name] = iv.source.value; }
        break;
      case 'upstream':
        if (!iv.source.nodeId || !iv.source.variableName) {
          throw new Error(
            `输入变量 "${iv.name}" 的上游映射未配置完成：` +
            (!iv.source.nodeId ? '未连接上游节点' : '未选择上游节点的输出变量') +
            '，请在设置面板中完成变量映射'
          );
        }
        resolved[iv.name] = nodeOutputs[iv.source.nodeId]?.[iv.source.variableName];
        break;
      case 'env':
        if (!iv.source.variableName) {
          throw new Error(`输入变量 "${iv.name}" 的环境变量映射未配置`);
        }
        resolved[iv.name] = envVars[iv.source.variableName];
        break;
      case 'threadVar':
        if (!iv.source.variableName) {
          throw new Error(`输入变量 "${iv.name}" 的线程变量映射未配置`);
        }
        resolved[iv.name] = threadVars[iv.source.variableName];
        break;
    }
  }
  return resolved;
}

// ─── 延迟函数 ────────────

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ─── 核心：执行单个节点 ────────────

async function executeNode(
  nodeId: string,
  nodes: FlowNode[],
  edges: FlowEdge[],
): Promise<void> {
  if (stopped) return;

  totalStepCount++;
  if (totalStepCount > MAX_TOTAL_STEPS) {
    throw new Error(`执行已超过全局步数限制 (${MAX_TOTAL_STEPS})，可能存在无限循环，已自动停止`);
  }

  const node = nodes.find((n) => n.id === nodeId);
  if (!node) return;

  sendNodeStatus(nodeId, 'running');
  await delay(100);

  try {
    const { data } = node;
    const inputVars = resolveInputVariables(data.inputVars);

    switch (data.nodeType) {
      case 'event-start': {
        sendNodeStatus(nodeId, 'completed');
        sendLog(nodeId, data.label, 'info', '▶ 流程执行开始');
        const downstream = getDownstreamNodes(nodeId, edges, nodes);
        for (const next of downstream) {
          if (stopped) return;
          await executeNode(next.id, nodes, edges);
        }
        break;
      }

      case 'normal': {
        const result = await executeInSandbox(
          data.code,
          inputVars,
          envVars,
          threadVars,
          (message: string) => {
            sendLog(nodeId, data.label, 'info', message);
          },
        );

        // 更新线程变量
        for (const [name, value] of Object.entries(result.varUpdates)) {
          threadVars[name] = value;
          sendVarUpdate(name, value);
        }

        // 端口路由
        const { targetPort, cleanOutputs } = extractPortFromResult(result.outputs, data.label);

        // 存储输出
        nodeOutputs[nodeId] = cleanOutputs;
        sendNodeOutput(nodeId, cleanOutputs);
        sendNodeStatus(nodeId, 'completed');

        if (targetPort) {
          await executePortRoute(nodeId, targetPort, edges, nodes, data.label);
        } else {
          const downstream = getDownstreamNodes(nodeId, edges, nodes);
          for (const next of downstream) {
            if (stopped) return;
            await executeNode(next.id, nodes, edges);
          }
        }
        break;
      }

      case 'beacon': {
        const config = data.beaconConfig;
        beaconHitCounts[nodeId] = (beaconHitCounts[nodeId] ?? 0) + 1;
        const hitCount = beaconHitCounts[nodeId];

        if (config && config.maxHits > 0 && hitCount > config.maxHits) {
          throw new Error(`信标 "${data.label}" 已达到最大使用次数限制: ${config.maxHits}`);
        }

        sendNodeStatus(nodeId, 'completed');
        sendLog(nodeId, data.label, 'info', `📍 信标 (第 ${hitCount} 次经过)`);

        let keepLooping = true;
        while (keepLooping) {
          keepLooping = false;
          try {
            const downstream = getDownstreamNodes(nodeId, edges, nodes);
            for (const next of downstream) {
              if (stopped) return;
              await executeNode(next.id, nodes, edges);
            }
          } catch (signal) {
            if (isFlashbackSignal(signal) && signal.targetBeaconId === nodeId) {
              beaconHitCounts[nodeId] = (beaconHitCounts[nodeId] ?? 0) + 1;
              const newHitCount = beaconHitCounts[nodeId];
              if (config && config.maxHits > 0 && newHitCount > config.maxHits) {
                throw new Error(`信标 "${data.label}" 已达到最大使用次数限制: ${config.maxHits}`);
              }
              sendNodeStatus(nodeId, 'running');
              await delay(100);
              sendNodeStatus(nodeId, 'completed');
              sendLog(nodeId, data.label, 'info', `📍 信标被闪回触达 (第 ${newHitCount} 次经过)`);
              keepLooping = true;
            } else {
              throw signal;
            }
          }
        }
        break;
      }

      case 'flashback': {
        const config = data.flashbackConfig;
        if (!config) throw new Error(`闪回节点 "${data.label}" 缺少配置`);

        let targetBeaconId: string;
        if (config.targetSource.type === 'static') {
          targetBeaconId = config.targetSource.beaconNodeId;
          if (!targetBeaconId) throw new Error(`闪回节点 "${data.label}" 未指定目标信标`);
        } else {
          const beaconLabel = nodeOutputs[config.targetSource.nodeId]?.[config.targetSource.variableName];
          if (!beaconLabel) throw new Error(`闪回节点 "${data.label}" 动态目标未解析到有效信标名称`);
          const beaconNode = nodes.find((n) => n.data.nodeType === 'beacon' && n.data.label === String(beaconLabel));
          if (!beaconNode) throw new Error(`未找到名为 "${beaconLabel}" 的信标节点`);
          targetBeaconId = beaconNode.id;
        }

        const targetNode = nodes.find((n) => n.id === targetBeaconId);
        if (!targetNode || targetNode.data.nodeType !== 'beacon') {
          throw new Error(`闪回节点 "${data.label}" 的目标不是信标节点`);
        }

        // 验证目标信标在当前线程可达范围内
        if (!reachableNodeIds.has(targetBeaconId)) {
          throw new Error(`闪回节点 "${data.label}" 的目标信标 "${targetNode.data.label}" 不在当前执行线路内，无法跨线程跳转`);
        }

        flashbackJumpCounts[nodeId] = (flashbackJumpCounts[nodeId] ?? 0) + 1;
        const jumpCount = flashbackJumpCounts[nodeId];

        if (jumpCount <= config.maxJumps) {
          sendNodeStatus(nodeId, 'completed');
          sendLog(nodeId, data.label, 'info', `⚡ 闪回到 "${targetNode.data.label}" (第 ${jumpCount}/${config.maxJumps} 次)`);
          throw new FlashbackSignal(targetBeaconId);
        } else {
          sendNodeStatus(nodeId, 'completed');
          sendLog(nodeId, data.label, 'info', `⚡ 闪回次数已达上限 (${config.maxJumps})，继续执行下游`);
          const downstream = getDownstreamNodes(nodeId, edges, nodes);
          for (const next of downstream) {
            if (stopped) return;
            await executeNode(next.id, nodes, edges);
          }
        }
        break;
      }
    }
  } catch (error) {
    if (isFlashbackSignal(error)) throw error;
    if (error instanceof NodeExecutionError) throw error;

    const errorMsg = error instanceof Error ? error.message : String(error);
    sendNodeStatus(nodeId, 'error');
    sendLog(nodeId, node.data.label, 'error', errorMsg);
    throw new NodeExecutionError(errorMsg);
  }
}

// ─── Worker 入口 ────────────

self.onmessage = async (event: MessageEvent) => {
  const msg = event.data;
  
  if (msg.type === 'stop') {
    stopped = true;
    return;
  }
  
  if (msg.type === 'start') {
    const payload = msg.payload as WorkerStartPayload;
    
    // 初始化 Worker 内部状态
    threadId = payload.threadId;
    stopped = false;
    totalStepCount = 0;
    envVars = Object.freeze({ ...payload.envVars });
    threadVars = { ...payload.threadVars };
    
    // 清空上次执行残留
    Object.keys(nodeOutputs).forEach(k => delete nodeOutputs[k]);
    Object.keys(beaconHitCounts).forEach(k => delete beaconHitCounts[k]);
    Object.keys(flashbackJumpCounts).forEach(k => delete flashbackJumpCounts[k]);
    
    // 计算当前线程可达的节点集合
    reachableNodeIds = computeReachableNodes(payload.startNodeId, payload.edges);
    
    try {
      await executeNode(payload.startNodeId, payload.nodes, payload.edges);
      sendMessage('completed', null);
    } catch (error) {
      if (isFlashbackSignal(error)) {
        const targetId = error.targetBeaconId;
        const targetNode = payload.nodes.find((n) => n.id === targetId);
        const targetLabel = targetNode?.data.label ?? targetId;
        sendMessage('error', {
          message: `闪回信号未被捕获：目标信标 "${targetLabel}" 不在当前执行路径上`,
        });
        return;
      }
      sendMessage('error', {
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
};
