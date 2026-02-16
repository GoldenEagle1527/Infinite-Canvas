import React, { useEffect } from 'react';
import { NodeType } from '@/types';
import styles from './CircularMenu.module.css';

interface CircularMenuProps {
  x: number;
  y: number;
  onClose: () => void;
  onSelect: (type: NodeType) => void;
}

const MENU_ITEMS: { type: NodeType; icon: string; label: string }[] = [
  { type: 'normal', icon: '✨', label: '普通' },
  { type: 'event-start', icon: '▶', label: '开始' },
  { type: 'beacon', icon: '📍', label: '信标' },
  { type: 'flashback', icon: '⚡', label: '闪回' },
];

export default function CircularMenu({ x, y, onClose, onSelect }: CircularMenuProps) {
  const radius = 80;

  useEffect(() => {
    // Close on escape
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div 
      className={styles.menuOverlay} 
      onClick={onClose}
      onContextMenu={(e) => { e.preventDefault(); onClose(); }}
    >
      <div 
        className={styles.menuContainer} 
        style={{ left: x, top: y }}
        onClick={(e) => e.stopPropagation()}
      >
        {MENU_ITEMS.map((item, index) => {
          // Calculate angle: Start from top (-PI/2) and distribute
          const angle = (index * 2 * Math.PI) / MENU_ITEMS.length - Math.PI / 2;
          const tx = Math.cos(angle) * radius;
          const ty = Math.sin(angle) * radius;
          
          return (
            <div
              key={item.type}
              className={styles.menuItem}
              style={{
                '--tx': `${tx}px`,
                '--ty': `${ty}px`,
                // Stagger animations slightly
                animationDelay: `${index * 0.05}s`
              } as React.CSSProperties}
              onClick={() => onSelect(item.type)}
            >
              <span className={styles.menuIcon}>{item.icon}</span>
              <span className={styles.menuLabel}>{item.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
