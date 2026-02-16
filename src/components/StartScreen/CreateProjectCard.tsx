import styles from './CreateProjectCard.module.css';

interface CreateProjectCardProps {
  onClick: () => void;
}

export default function CreateProjectCard({ onClick }: CreateProjectCardProps) {
  return (
    <div className={styles.card} onClick={onClick}>
      <div className={styles.content}>
        <div className={styles.icon}>+</div>
        <div className={styles.text}>创建项目</div>
      </div>
    </div>
  );
}
