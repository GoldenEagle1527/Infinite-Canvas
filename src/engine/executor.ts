/**
 * 主执行器 —— 执行引擎的核心
 *
 * 协调整个流程的执行：
 * 1. 查找 event-start 节点
 * 2. 初始化全局变量（从 store 中获取）
 * 3. 从 event-start 开始，按连接顺序递归遍历执行每个节点
 * 4. 信标节点作为锚点，闪回节点通过 FlashbackSignal 实现跳转
 */

import type { FlowNode, FlowEdge, InputVariable, ExecutionContext } from '@/types';
import { useFlowStore } from '@/store/useFlowStore';
import { useExecutionStore } from '@/store/useExecutionStore';
import { executeInSandbox } from './sandbox';
import { getDownstreamNodes } from './graphTraversal';
import { PORT_ENUM, normalizeHandleId } from '@/utils/nodeUtils';

/**
 * 自定义错误类，用于标识已经被处理过的节点执行错误。
 * 当下游节点出错后，错误会被标记并向上传播，
 * 上游节点捕获到此类错误时不会重复标记自身为 error。
 */
class NodeExecutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NodeExecutionError';
  }
}

/**
 * 闪回信号 —— 用于中断当前执行流并跳回到指定信标节点。
 * 不是 Error 子类，通过 throw 传播到信标节点的 catch 块中。
 * 使用 isFlashbackSignal 属性进行识别（比 instanceof 更稳健）。
 */
class FlashbackSignal {
  readonly isFlashbackSignal = true;
  constructor(public readonly targetBeaconId: string) {}
}

/** 检查一个值是否为 FlashbackSignal */
function isFlashbackSignal(value: unknown): value is FlashbackSignal {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as any).isFlashbackSignal === true
  );
}

/** 全局执行步数限制，防止无限循环导致卡死 */
const MAX_TOTAL_STEPS = 10000;
/** 当前执行的总步数计数器（每次 executeFlow 重置） */
let totalStepCount = 0;

/**
 * 执行整个流程
 *
 * 入口函数，由 RunButton 调用。
 * 通过 Zustand store 的 getState() 获取和更新状态，不依赖 React 组件。
 */
export async function executeFlow(): Promise<void> {
  const flowStore = useFlowStore.getState();
  const executionStore = useExecutionStore.getState();

  // 重置状态
  executionStore.resetExecution();
  flowStore.resetAllExecutionStatus();
  executionStore.startExecution();
  totalStepCount = 0; // 重置全局步数计数器

  try {
    // 1. 查找事件开始节点
    const startNode = flowStore.findEventStartNode();
    if (!startNode) {
      throw new Error('未找到"事件开始"节点，请添加一个事件开始节点');
    }

    // 2. 初始化全局变量（从 store 中获取）
    const { nodes, edges, globalVariables } = flowStore;
    for (const gv of globalVariables) {
      try {
        useExecutionStore.getState().setGlobalVar(gv.name, JSON.parse(gv.defaultValue));
      } catch {
        useExecutionStore.getState().setGlobalVar(gv.name, gv.defaultValue);
      }
    }

    // 3. 从 event-start 节点开始执行
    await executeNode(startNode.id, nodes, edges);

    // 4. 执行完成
    useExecutionStore.getState().setCompleted();
  } catch (error) {
    // 处理未被捕获的 FlashbackSignal（目标信标不在执行路径上）
    if (isFlashbackSignal(error)) {
      const targetId = error.targetBeaconId;
      const targetNode = flowStore.nodes.find((n) => n.id === targetId);
      const targetLabel = targetNode?.data.label ?? targetId;
      useExecutionStore.getState().setError(
        `闪回信号未被捕获：目标信标 "${targetLabel}" 不在当前执行路径上，请检查流程结构`,
      );
      return;
    }
    useExecutionStore.getState().setError(
      error instanceof Error ? error.message : String(error),
    );
  }
}

/**
 * 停止执行（由 RunButton 的停止按钮调用）
 */
export function stopFlow(): void {
  useExecutionStore.getState().stopExecution();
}

// ─── 内部函数 ───────────────────────────────────────────

/**
 * 端口路由结果
 */
interface PortRouteResult {
  targetPort: string | null;         // 标准化后的端口名，null 表示不路由
  cleanOutputs: Record<string, any>; // 去掉 __port__ 后的输出变量
}

/**
 * 从节点执行结果中提取端口路由信息
 *
 * @param outputs - 沙箱执行返回的 outputs
 * @param nodeType - 节点类型
 * @param nodeLabel - 节点名称（用于错误提示）
 * @returns 端口路由结果
 */
function extractPortFromResult(
  outputs: Record<string, any>,
  nodeLabel: string,
): PortRouteResult {
  // 情况1: 返回值包含 __port__ 字段
  if (outputs && typeof outputs === 'object' && '__port__' in outputs) {
    const rawPort = outputs.__port__;
    const targetPort = normalizeHandleId(String(rawPort));
    
    if (!targetPort) {
      const validPorts = Object.entries(PORT_ENUM)
        .map(([key, val]) => `Port.${key} ("${val}")`)
        .join(', ');
      throw new Error(
        `节点 "${nodeLabel}" 的 __port__ 值无效: "${rawPort}"\n` +
        `有效的端口名: ${validPorts}`
      );
    }
    
    // 移除 __port__ 字段，返回干净的输出变量
    const { __port__, ...cleanOutputs } = outputs;
    return { targetPort, cleanOutputs };
  }
  
  // 情况2: 无端口路由，返回全部输出
  return { targetPort: null, cleanOutputs: outputs };
}

/**
 * 执行端口路由逻辑 - 只执行目标端口的下游，其余标记为 skipped
 *
 * @param nodeId - 当前节点 ID
 * @param targetPort - 目标端口名
 * @param edges - 所有边
 * @param nodes - 所有节点
 * @param nodeLabel - 节点名称（用于日志）
 */
async function executePortRoute(
  nodeId: string,
  targetPort: string,
  edges: FlowEdge[],
  nodes: FlowNode[],
  nodeLabel: string,
): Promise<void> {
  const flowStore = useFlowStore.getState();
  const executionStore = useExecutionStore.getState();
  
  // 获取目标端口的下游节点
  const downstream = getDownstreamNodes(nodeId, edges, nodes, targetPort);
  
  if (downstream.length === 0) {
    executionStore.addLog({
      timestamp: Date.now(),
      nodeId,
      nodeName: nodeLabel,
      level: 'warn',
      message: `端口 "${targetPort}" 没有连接下游节点`,
    });
  } else {
    executionStore.addLog({
      timestamp: Date.now(),
      nodeId,
      nodeName: nodeLabel,
      level: 'info',
      message: `端口路由: ${targetPort}`,
    });
  }
  
  // 标记所有其他端口的下游节点为 skipped
  const allConnectedEdges = edges.filter((e) => e.source === nodeId);
  const otherHandleIds = [
    ...new Set(allConnectedEdges.map((e) => e.sourceHandle).filter((h): h is string => !!h && h !== targetPort)),
  ];
  for (const handleId of otherHandleIds) {
    const skippedNodes = getDownstreamNodes(nodeId, edges, nodes, handleId);
    for (const sn of skippedNodes) {
      flowStore.setNodeExecutionStatus(sn.id, 'skipped');
    }
  }
  
  // 执行目标分支
  for (const next of downstream) {
    if (!executionStore.isRunning) return;
    await executeNode(next.id, nodes, edges);
  }
}

/**
 * 递归执行单个节点
 */
async function executeNode(
  nodeId: string,
  nodes: FlowNode[],
  edges: FlowEdge[],
): Promise<void> {
  const flowStore = useFlowStore.getState();
  const executionStore = useExecutionStore.getState();

  // 检查是否已停止
  if (!executionStore.isRunning) return;

  // 全局步数安全限制
  totalStepCount++;
  if (totalStepCount > MAX_TOTAL_STEPS) {
    throw new Error(
      `执行已超过全局步数限制 (${MAX_TOTAL_STEPS})，可能存在无限循环，已自动停止`
    );
  }

  const node = nodes.find((n) => n.id === nodeId);
  if (!node) return;

  // 标记为运行中
  flowStore.setNodeExecutionStatus(nodeId, 'running');
  useExecutionStore.getState().setCurrentNode(nodeId);

  // 添加一个小延迟，让 UI 有时间更新（可视化效果）
  await delay(100);

  try {
    const { data } = node;

    // 1. 收集输入变量的实际值
    const inputVars = resolveInputVariables(
      data.inputVars,
      useExecutionStore.getState().context,
    );

    // 2. 根据节点类型执行不同逻辑
    switch (data.nodeType) {
      case 'event-start': {
        // 事件开始节点不执行代码，直接标记完成并继续下游
        flowStore.setNodeExecutionStatus(nodeId, 'completed');
        useExecutionStore.getState().addLog({
          timestamp: Date.now(),
          nodeId,
          nodeName: data.label,
          level: 'info',
          message: '▶ 流程执行开始',
        });

        const downstream = getDownstreamNodes(nodeId, edges, nodes);
        for (const next of downstream) {
          if (!useExecutionStore.getState().isRunning) return;
          await executeNode(next.id, nodes, edges);
        }
        break;
      }

      case 'normal': {
        // 执行用户 JS 代码，传入实时日志回调
        const result = await executeInSandbox(
          data.code,
          inputVars,
          useExecutionStore.getState().context.globalVars,
          (message: string) => {
            // 实时添加日志
            useExecutionStore.getState().addLog({
              timestamp: Date.now(),
              nodeId,
              nodeName: data.label,
              level: 'info',
              message,
            });
          },
        );

        // 更新全局变量
        for (const [name, value] of Object.entries(result.globalUpdates)) {
          useExecutionStore.getState().setGlobalVar(name, value);
        }

        // 提取端口路由信息
        const { targetPort, cleanOutputs } = extractPortFromResult(
          result.outputs,
          data.label,
        );

        // 存储输出变量（去掉 __port__ 字段后的）
        useExecutionStore.getState().setNodeOutput(nodeId, cleanOutputs);

        // 同步输出变量到节点数据（从执行结果中提取 key）
        const outputKeys = Object.keys(cleanOutputs);
        if (outputKeys.length > 0) {
          flowStore.syncOutputVariablesWithResult(nodeId, outputKeys);
        }

        flowStore.setNodeExecutionStatus(nodeId, 'completed');

        // 根据是否有端口路由决定执行逻辑
        if (targetPort) {
          // 有端口路由 - 只执行目标端口的下游
          await executePortRoute(nodeId, targetPort, edges, nodes, data.label);
        } else {
          // 无端口路由 - 执行所有下游
          const downstream = getDownstreamNodes(nodeId, edges, nodes);
          for (const next of downstream) {
            if (!useExecutionStore.getState().isRunning) return;
            await executeNode(next.id, nodes, edges);
          }
        }
        break;
      }

      case 'beacon': {
        // 信标节点：作为锚点，捕获 FlashbackSignal 实现循环跳转
        const config = data.beaconConfig;
        const executionStore = useExecutionStore.getState();

        // 递增被经过次数
        const hitCount = executionStore.incrementBeaconHit(nodeId);

        // 检查最大次数限制
        if (config && config.maxHits > 0 && hitCount > config.maxHits) {
          throw new Error(
            `信标 "${data.label}" 已达到最大使用次数限制: ${config.maxHits}`
          );
        }

        flowStore.setNodeExecutionStatus(nodeId, 'completed');
        useExecutionStore.getState().addLog({
          timestamp: Date.now(),
          nodeId,
          nodeName: data.label,
          level: 'info',
          message: `📍 信标 (第 ${hitCount} 次经过)`,
        });

        // 执行下游，捕获 FlashbackSignal 实现循环
        let keepLooping = true;
        while (keepLooping) {
          keepLooping = false;
          try {
            const downstream = getDownstreamNodes(nodeId, edges, nodes);
            for (const next of downstream) {
              if (!useExecutionStore.getState().isRunning) return;
              await executeNode(next.id, nodes, edges);
            }
          } catch (signal) {
            if (isFlashbackSignal(signal) && signal.targetBeaconId === nodeId) {
              // 闪回到当前信标，重新执行下游
              const newHitCount = useExecutionStore.getState().incrementBeaconHit(nodeId);
              if (config && config.maxHits > 0 && newHitCount > config.maxHits) {
                throw new Error(
                  `信标 "${data.label}" 已达到最大使用次数限制: ${config.maxHits}`
                );
              }
              flowStore.setNodeExecutionStatus(nodeId, 'running');
              await delay(100);
              flowStore.setNodeExecutionStatus(nodeId, 'completed');
              useExecutionStore.getState().addLog({
                timestamp: Date.now(),
                nodeId,
                nodeName: data.label,
                level: 'info',
                message: `📍 信标被闪回触达 (第 ${newHitCount} 次经过)`,
              });
              keepLooping = true; // 继续循环
            } else {
              throw signal; // 不是发给当前信标的信号，向上传播
            }
          }
        }
        break;
      }

      case 'flashback': {
        // 闪回节点：跳回指定的信标节点
        const config = data.flashbackConfig;
        if (!config) {
          throw new Error(`闪回节点 "${data.label}" 缺少配置`);
        }

        const executionStore = useExecutionStore.getState();

        // 解析目标信标 ID
        let targetBeaconId: string;
        if (config.targetSource.type === 'static') {
          targetBeaconId = config.targetSource.beaconNodeId;
          if (!targetBeaconId) {
            throw new Error(`闪回节点 "${data.label}" 未指定目标信标`);
          }
        } else {
          // 动态：从上游输出变量获取信标节点名称，然后查找对应节点
          const beaconLabel = executionStore.context
            .nodeOutputs[config.targetSource.nodeId]
            ?.[config.targetSource.variableName];
          if (!beaconLabel) {
            throw new Error(
              `闪回节点 "${data.label}" 动态目标未解析到有效信标名称`
            );
          }
          const beaconNode = nodes.find(
            (n) => n.data.nodeType === 'beacon' && n.data.label === String(beaconLabel)
          );
          if (!beaconNode) {
            throw new Error(`未找到名为 "${beaconLabel}" 的信标节点`);
          }
          targetBeaconId = beaconNode.id;
        }

        // 验证目标节点确实是信标
        const targetNode = nodes.find((n) => n.id === targetBeaconId);
        if (!targetNode || targetNode.data.nodeType !== 'beacon') {
          throw new Error(
            `闪回节点 "${data.label}" 的目标不是信标节点`
          );
        }

        // 递增跳转次数
        const jumpCount = executionStore.incrementFlashbackJump(nodeId);

        if (jumpCount <= config.maxJumps) {
          // 未达上限：跳回信标
          flowStore.setNodeExecutionStatus(nodeId, 'completed');
          useExecutionStore.getState().addLog({
            timestamp: Date.now(),
            nodeId,
            nodeName: data.label,
            level: 'info',
            message: `⚡ 闪回到 "${targetNode.data.label}" (第 ${jumpCount}/${config.maxJumps} 次)`,
          });
          throw new FlashbackSignal(targetBeaconId);
        } else {
          // 已达上限：继续执行下游
          flowStore.setNodeExecutionStatus(nodeId, 'completed');
          useExecutionStore.getState().addLog({
            timestamp: Date.now(),
            nodeId,
            nodeName: data.label,
            level: 'info',
            message: `⚡ 闪回次数已达上限 (${config.maxJumps})，继续执行下游`,
          });
          const downstream = getDownstreamNodes(nodeId, edges, nodes);
          for (const next of downstream) {
            if (!useExecutionStore.getState().isRunning) return;
            await executeNode(next.id, nodes, edges);
          }
        }
        break;
      }

    }
  } catch (error) {
    // 闪回信号需要穿透，不是错误
    if (isFlashbackSignal(error)) {
      throw error;
    }
    // 如果是下游节点已处理的错误，直接向上传播，不重复标记当前节点
    if (error instanceof NodeExecutionError) {
      throw error;
    }
    // 当前节点自身的错误：标记为 error 并记录日志
    const errorMsg = error instanceof Error ? error.message : String(error);
    flowStore.setNodeExecutionStatus(nodeId, 'error');
    useExecutionStore.getState().addLog({
      timestamp: Date.now(),
      nodeId,
      nodeName: node.data.label,
      level: 'error',
      message: errorMsg,
    });
    // 包装为 NodeExecutionError 后向上传播，防止上游节点被误标记
    throw new NodeExecutionError(errorMsg);
  }
}

/**
 * 解析输入变量的实际值
 *
 * 根据 InputVariable 的 source 类型，从手动值、上游节点输出或全局变量中获取实际值。
 */
function resolveInputVariables(
  inputVars: InputVariable[],
  context: ExecutionContext,
): Record<string, any> {
  const resolved: Record<string, any> = {};

  for (const iv of inputVars) {
    switch (iv.source.type) {
      case 'manual':
        // 尝试 JSON 解析，失败则作为字符串
        try {
          resolved[iv.name] = JSON.parse(iv.source.value);
        } catch {
          resolved[iv.name] = iv.source.value;
        }
        break;
      case 'upstream':
        // 检查上游映射是否为空
        if (!iv.source.nodeId || !iv.source.variableName) {
          throw new Error(
            `输入变量 "${iv.name}" 的上游映射未配置完成：` +
            (!iv.source.nodeId ? '未连接上游节点' : `未选择上游节点的输出变量`) +
            `，请在设置面板中完成变量映射`
          );
        }
        resolved[iv.name] =
          context.nodeOutputs[iv.source.nodeId]?.[iv.source.variableName];
        break;
      case 'global':
        // 检查全局变量映射是否为空
        if (!iv.source.variableName) {
          throw new Error(
            `输入变量 "${iv.name}" 的全局变量映射未配置：未选择全局变量，请在设置面板中完成变量映射`
          );
        }
        resolved[iv.name] = context.globalVars[iv.source.variableName];
        break;
    }
  }

  return resolved;
}

/**
 * 延迟辅助函数，用于在节点执行间添加可视化延迟
 */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
