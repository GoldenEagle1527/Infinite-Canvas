import { useRef, useCallback, useState } from 'react';
import { useProjectFlowStore } from '@/store/ProjectStoreContext';
import styles from './VarsCapsuleBar.module.css';

/**
 * VarsCapsuleBar - 画布上方的变量池胶囊栏（只读自动展示版本）
 * 
 * 功能：
 * - 横向显示所有自动解析的变量胶囊
 * - 鼠标悬浮显示默认值 tooltip
 * - 横向滚动 + 边缘消散效果
 * 
 * 变更：
 * - 移除手动添加/编辑/删除功能
 * - 变量现在通过 scanVarsFromNodes 自动解析生成
 */
export default function VarsCapsuleBar() {
  const varDeclarations = useProjectFlowStore((s) => s.varDeclarations);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [hoveredVar, setHoveredVar] = useState<string | null>(null);
  const [tooltipPosition, setTooltipPosition] = useState<{ top: number; left: number } | null>(null);

  // 横向滚轮滚动
  const handleWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    if (scrollContainerRef.current) {
      e.preventDefault();
      scrollContainerRef.current.scrollLeft += e.deltaY;
    }
  }, []);

  // 鼠标进入胶囊
  const handleMouseEnter = useCallback((varName: string, event: React.MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setHoveredVar(varName);
    setTooltipPosition({
      top: rect.bottom + 8,
      left: rect.left + rect.width / 2,
    });
  }, []);

  // 鼠标离开胶囊
  const handleMouseLeave = useCallback(() => {
    setHoveredVar(null);
    setTooltipPosition(null);
  }, []);

  return (
    <div className={styles.bar}>
      <div 
        className={styles.scrollContainer} 
        ref={scrollContainerRef}
        onWheel={handleWheel}
      >
        <div className={styles.capsuleList}>
          {varDeclarations.length === 0 ? (
            <div className={styles.emptyHint}>
              暂无变量 - 在节点代码中使用 vars.set("key", value) 自动创建
            </div>
          ) : (
            varDeclarations.map((varDecl) => (
              <div
                key={varDecl.name}
                className={styles.capsule}
                data-has-default={varDecl.defaultValue ? 'true' : 'false'}
                data-type={varDecl.type || 'unknown'}
                onMouseEnter={(e) => handleMouseEnter(varDecl.name, e)}
                onMouseLeave={handleMouseLeave}
              >
                <span className={styles.capsuleName}>{varDecl.name}</span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Tooltip - fixed 定位，在画布上方显示 */}
      {hoveredVar && tooltipPosition && (() => {
        const varDecl = varDeclarations.find((v) => v.name === hoveredVar);
        if (!varDecl) return null;
        
        return (
          <div
            className={styles.tooltip}
            style={{
              top: `${tooltipPosition.top}px`,
              left: `${tooltipPosition.left}px`,
              transform: 'translate(-50%, 0)',
            }}
          >
            <div className={styles.tooltipContent}>
              <div className={styles.tooltipLabel}>变量名:</div>
              <div className={styles.tooltipValue}>{varDecl.name}</div>
              
              <div className={styles.tooltipLabel}>类型:</div>
              <div className={styles.tooltipValue}>
                {varDecl.type || 'unknown'}
              </div>
              
              <div className={styles.tooltipLabel}>默认值:</div>
              <div className={styles.tooltipValue}>
                {varDecl.defaultValue ? (
                  <code>{varDecl.defaultValue}</code>
                ) : (
                  <span className={styles.tooltipNoValue}>未设置默认值</span>
                )}
              </div>
            </div>
            
            {/* 箭头 */}
            <div className={styles.tooltipArrow}></div>
          </div>
        );
      })()}
    </div>
  );
}
