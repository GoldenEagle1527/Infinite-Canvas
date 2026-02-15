/**
 * 主执行器 —— 执行引擎的核心
 *
 * 协调整个流程的执行：
 * 1. 查找 event-start 节点
 * 2. 初始化全局变量（从 define-variables 节点收集）
 * 3. 从 event-start 开始，按连接顺序递归遍历执行每个节点
 */

import type { FlowNode, FlowEdge, InputVariable, ExecutionContext } from '@/types';
import { useFlowStore } from '@/store/useFlowStore';
import { useExecutionStore } from '@/store/useExecutionStore';
import { executeInSandbox } from './sandbox';
import { getDownstreamNodes } from './graphTraversal';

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
        // 执行用户 JS 代码
        const result = executeInSandbox(
          data.code,
          inputVars,
          useExecutionStore.getState().context.globalVars,
        );

        // 记录沙箱日志
        for (const log of result.logs) {
          useExecutionStore.getState().addLog({
            timestamp: Date.now(),
            nodeId,
            nodeName: data.label,
            level: 'info',
            message: log,
          });
        }

        // 存储输出变量
        useExecutionStore.getState().setNodeOutput(nodeId, result.outputs);

        // 更新全局变量
        for (const [name, value] of Object.entries(result.globalUpdates)) {
          useExecutionStore.getState().setGlobalVar(name, value);
        }

        flowStore.setNodeExecutionStatus(nodeId, 'completed');

        // 继续下游
        const downstream = getDownstreamNodes(nodeId, edges, nodes);
        for (const next of downstream) {
          if (!useExecutionStore.getState().isRunning) return;
          await executeNode(next.id, nodes, edges);
        }
        break;
      }

      case 'condition': {
        const config = data.conditionConfig;
        if (!config || !config.variableName) {
          throw new Error(`条件节点 "${data.label}" 未配置条件变量`);
        }

        // 检查 True/False 分支是否配置
        if (!config.trueHandleId && !config.falseHandleId) {
          throw new Error(`条件节点 "${data.label}" 未配置任何输出分支`);
        }

        // 获取条件变量值
        const condValue = inputVars[config.variableName];
        
        // 确保是布尔值
        const condResult = Boolean(condValue);

        useExecutionStore.getState().addLog({
          timestamp: Date.now(),
          nodeId,
          nodeName: data.label,
          level: 'info',
          message: `条件变量 "${config.variableName}" = ${condResult}`,
        });

        flowStore.setNodeExecutionStatus(nodeId, 'completed');

        // 根据条件结果选择分支
        const targetHandleId = condResult ? config.trueHandleId : config.falseHandleId;

        // 如果对应的分支未配置，则报错
        if (!targetHandleId) {
          throw new Error(`条件节点 "${data.label}" 的 ${condResult ? 'True' : 'False'} 分支未配置输出端口`);
        }
        const downstream = getDownstreamNodes(nodeId, edges, nodes, targetHandleId);

        // 标记未选中分支的节点为 skipped
        const otherHandleId = condResult ? config.falseHandleId : config.trueHandleId;
        const skippedNodes = getDownstreamNodes(nodeId, edges, nodes, otherHandleId);
        for (const sn of skippedNodes) {
          flowStore.setNodeExecutionStatus(sn.id, 'skipped');
        }

        for (const next of downstream) {
          if (!useExecutionStore.getState().isRunning) return;
          await executeNode(next.id, nodes, edges);
        }
        break;
      }

      case 'loop': {
        const loopConfig = data.loopConfig;
        if (!loopConfig) {
          throw new Error(`循环节点 "${data.label}" 缺少循环配置`);
        }

        const downstream = getDownstreamNodes(nodeId, edges, nodes);
        const paramNames = Object.keys(inputVars);
        const paramValues = Object.values(inputVars);

        if (loopConfig.mode === 'count') {
          // count 模式：执行固定次数
          // eslint-disable-next-line @typescript-eslint/no-implied-eval
          const countFn = new Function(
            ...paramNames,
            'globals',
            `return (${loopConfig.countExpression || '0'})`,
          );
          const count = Number(
            countFn(
              ...paramValues,
              useExecutionStore.getState().context.globalVars,
            ),
          );

          for (let i = 0; i < count; i++) {
            if (!useExecutionStore.getState().isRunning) return;

            useExecutionStore.getState().setGlobalVar(loopConfig.iteratorVarName, i);
            useExecutionStore.getState().addLog({
              timestamp: Date.now(),
              nodeId,
              nodeName: data.label,
              level: 'info',
              message: `循环迭代 ${i + 1}/${count}`,
            });

            for (const next of downstream) {
              if (!useExecutionStore.getState().isRunning) return;
              await executeNode(next.id, nodes, edges);
            }
          }
        } else {
          // while 模式：条件为真时持续执行
          let iteration = 0;
          const maxIterations = 10000; // 安全限制，防止无限循环

          while (iteration < maxIterations) {
            if (!useExecutionStore.getState().isRunning) return;

            // eslint-disable-next-line @typescript-eslint/no-implied-eval
            const whileFn = new Function(
              ...paramNames,
              'globals',
              `return (${loopConfig.whileExpression || 'false'})`,
            );
            const shouldContinue = whileFn(
              ...paramValues,
              useExecutionStore.getState().context.globalVars,
            );
            if (!shouldContinue) break;

            useExecutionStore.getState().setGlobalVar(loopConfig.iteratorVarName, iteration);
            useExecutionStore.getState().addLog({
              timestamp: Date.now(),
              nodeId,
              nodeName: data.label,
              level: 'info',
              message: `while 循环迭代 ${iteration + 1}`,
            });

            for (const next of downstream) {
              if (!useExecutionStore.getState().isRunning) return;
              await executeNode(next.id, nodes, edges);
            }
            iteration++;
          }

          if (iteration >= maxIterations) {
            useExecutionStore.getState().addLog({
              timestamp: Date.now(),
              nodeId,
              nodeName: data.label,
              level: 'warn',
              message: `循环达到最大迭代次数限制 (${maxIterations})，已自动停止`,
            });
          }
        }

        flowStore.setNodeExecutionStatus(nodeId, 'completed');
        break;
      }

    }
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    flowStore.setNodeExecutionStatus(nodeId, 'error');
    useExecutionStore.getState().addLog({
      timestamp: Date.now(),
      nodeId,
      nodeName: node.data.label,
      level: 'error',
      message: errorMsg,
    });
    throw error; // 向上传播错误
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
        resolved[iv.name] =
          context.nodeOutputs[iv.source.nodeId]?.[iv.source.variableName];
        break;
      case 'global':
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
