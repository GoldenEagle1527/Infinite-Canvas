import React, { useState, useCallback } from 'react';
import styles from './RingChart.module.css';

interface RingChartProps {
  stats: {
    total: number;
    running: number;
    completed: number;
    error: number;
    cancelled: number;
    byVersion: Array<{
      versionId: string;
      projectName: string;
      versionNumber: number;
      count: number;
      running: number;
    }>;
  };
}

// 颜色数组，用于不同版本的弧段
const COLORS = [
  '#4F8EF7',
  '#FF6B6B',
  '#FFD93D',
  '#6BCB77',
  '#9B59B6',
  '#E67E22',
  '#1ABC9C',
  '#E74C3C',
];

// SVG 参数
const RADIUS = 80;
const STROKE_WIDTH = 22;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const SVG_SIZE = (RADIUS + STROKE_WIDTH) * 2 + 10;
const CENTER = SVG_SIZE / 2;

interface TooltipData {
  projectName: string;
  versionNumber: number;
  count: number;
  running: number;
  x: number;
  y: number;
}

const RingChart: React.FC<RingChartProps> = ({ stats }) => {
  const [tooltip, setTooltip] = useState<TooltipData | null>(null);

  // 计算弧段数据 - 只显示运行中的任务
  const segments = React.useMemo(() => {
    // 过滤出有运行中任务的版本
    const runningVersions = stats.byVersion.filter(v => v.running > 0);
    
    if (stats.running === 0 || runningVersions.length === 0) {
      return [];
    }

    let currentOffset = 0;
    return runningVersions.map((version, index) => {
      const ratio = version.running / stats.running;
      const dashLength = CIRCUMFERENCE * ratio;
      const dashGap = CIRCUMFERENCE - dashLength;
      const offset = -currentOffset;
      currentOffset += dashLength;

      return {
        dashArray: `${dashLength} ${dashGap}`,
        dashOffset: offset,
        color: COLORS[index % COLORS.length],
        ...version,
      };
    });
  }, [stats]);

  const handleMouseEnter = useCallback(
    (
      segment: typeof segments[0],
      event: React.MouseEvent<SVGCircleElement>
    ) => {
      const rect = event.currentTarget.getBoundingClientRect();
      const svgRect = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
      
      if (svgRect) {
        setTooltip({
          projectName: segment.projectName,
          versionNumber: segment.versionNumber,
          count: segment.count,
          running: segment.running,
          x: rect.left + rect.width / 2 - svgRect.left,
          y: rect.top - svgRect.top,
        });
      }
    },
    []
  );

  const handleMouseLeave = useCallback(() => {
    setTooltip(null);
  }, []);

  // 空状态 - 没有运行中的任务时显示空状态
  if (stats.running === 0 || segments.length === 0) {
    return (
      <div className={styles.container}>
        <div className={styles.svgContainer}>
          <svg width={SVG_SIZE} height={SVG_SIZE} className={styles.ring}>
            {/* 背景环 */}
            <circle
              cx={CENTER}
              cy={CENTER}
              r={RADIUS}
              fill="none"
              stroke="var(--border-color)"
              strokeWidth={STROKE_WIDTH}
              className={styles.backgroundRing}
            />
            {/* 中心文字 */}
            <text
              x={CENTER}
              y={CENTER - 8}
              textAnchor="middle"
              fill="var(--text-tertiary)"
              fontSize="48"
              fontWeight="700"
            >
              0
            </text>
            <text
              x={CENTER}
              y={CENTER + 20}
              textAnchor="middle"
              fill="var(--text-tertiary)"
              fontSize="14"
            >
              运行中
            </text>
          </svg>
        </div>
        <div className={styles.emptyState}>
          <span>暂无数据</span>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <div className={styles.svgContainer}>
        <svg width={SVG_SIZE} height={SVG_SIZE} className={styles.ring}>
          {/* 背景环 */}
          <circle
            cx={CENTER}
            cy={CENTER}
            r={RADIUS}
            fill="none"
            stroke="var(--border-color)"
            strokeWidth={STROKE_WIDTH}
            opacity={0.2}
            className={styles.backgroundRing}
          />

          {/* 弧段 */}
          <g transform={`rotate(-90 ${CENTER} ${CENTER})`}>
            {segments.map((segment, index) => (
              <circle
                key={segment.versionId}
                cx={CENTER}
                cy={CENTER}
                r={RADIUS}
                fill="none"
                stroke={segment.color}
                strokeWidth={STROKE_WIDTH}
                strokeDasharray={segment.dashArray}
                strokeDashoffset={segment.dashOffset}
                strokeLinecap="round"
                className={styles.segment}
                onMouseEnter={(e) => handleMouseEnter(segment, e)}
                onMouseLeave={handleMouseLeave}
                style={{
                  transition: 'all 0.6s ease',
                  transitionDelay: `${index * 0.05}s`,
                }}
              />
            ))}
          </g>

          {/* 中心文字 */}
          <text
            x={CENTER}
            y={CENTER - 8}
            textAnchor="middle"
            fill="var(--accent-color)"
            fontSize="48"
            fontWeight="700"
          >
            {stats.running}
          </text>
          <text
            x={CENTER}
            y={CENTER + 20}
            textAnchor="middle"
            fill="var(--text-secondary)"
            fontSize="14"
            fontWeight="500"
          >
            运行中
          </text>
        </svg>

        {/* Tooltip */}
        {tooltip && (
          <div
            className={styles.tooltip}
            style={{
              left: `${tooltip.x}px`,
              top: `${tooltip.y}px`,
            }}
          >
            <strong>
              {tooltip.projectName} v{tooltip.versionNumber}
            </strong>
            <div>
              运行中: {tooltip.running} 次
            </div>
          </div>
        )}
      </div>

      {/* 图例 */}
      {segments.length > 0 && (
        <div className={styles.legend}>
          {segments.map((segment) => (
            <div key={segment.versionId} className={styles.legendItem}>
              <div
                className={styles.legendColor}
                style={{ backgroundColor: segment.color }}
              />
              <span>
                {segment.projectName} v{segment.versionNumber}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default React.memo(RingChart);
