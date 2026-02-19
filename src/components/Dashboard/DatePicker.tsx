
import { useState, useEffect } from 'react';
import styles from './DatePicker.module.css';

interface DatePickerProps {
  value: string | null;  // YYYY-MM-DD 格式
  onChange: (date: string | null) => void;
}

export default function DatePicker({ value, onChange }: DatePickerProps) {
  const [currentYear, setCurrentYear] = useState(new Date().getFullYear());
  const [currentMonth, setCurrentMonth] = useState(new Date().getMonth());

  // 当有值时，更新当前年月
  useEffect(() => {
    if (value) {
      const [year, month] = value.split('-').map(Number);
      setCurrentYear(year);
      setCurrentMonth(month - 1);
    }
  }, [value]);

  const getDaysInMonth = (year: number, month: number) => {
    return new Date(year, month + 1, 0).getDate();
  };

  const getFirstDayOfMonth = (year: number, month: number) => {
    return new Date(year, month, 1).getDay();
  };

  const handleDateClick = (day: number) => {
    const dateStr = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    onChange(dateStr);
  };

  const handleClear = () => {
    onChange(null);
  };

  const handlePrevMonth = () => {
    if (currentMonth === 0) {
      setCurrentYear(currentYear - 1);
      setCurrentMonth(11);
    } else {
      setCurrentMonth(currentMonth - 1);
    }
  };

  const handleNextMonth = () => {
    if (currentMonth === 11) {
      setCurrentYear(currentYear + 1);
      setCurrentMonth(0);
    } else {
      setCurrentMonth(currentMonth + 1);
    }
  };

  const renderCalendar = () => {
    const daysInMonth = getDaysInMonth(currentYear, currentMonth);
    const firstDay = getFirstDayOfMonth(currentYear, currentMonth);
    const days = [];

    // 填充空白
    for (let i = 0; i < firstDay; i++) {
      days.push(<div key={`empty-${i}`} className={styles.emptyDay} />);
    }

    // 填充日期
    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const isSelected = value === dateStr;
      const isToday = (() => {
        const today = new Date();
        return today.getFullYear() === currentYear &&
               today.getMonth() === currentMonth &&
               today.getDate() === day;
      })();

      days.push(
        <button
          key={day}
          className={`${styles.day} ${isSelected ? styles.selected : ''} ${isToday ? styles.today : ''}`}
          onClick={() => handleDateClick(day)}
        >
          {day}
        </button>
      );
    }

    return days;
  };

  return (
    <div className={styles.datePicker}>
      <div className={styles.calendar}>
        <div className={styles.calendarHeader}>
          <button className={styles.navBtn} onClick={handlePrevMonth}>‹</button>
          <span className={styles.monthYear}>
            {currentYear}年{currentMonth + 1}月
          </span>
          <button className={styles.navBtn} onClick={handleNextMonth}>›</button>
        </div>

        <div className={styles.weekdays}>
          <span>日</span>
          <span>一</span>
          <span>二</span>
          <span>三</span>
          <span>四</span>
          <span>五</span>
          <span>六</span>
        </div>

        <div className={styles.days}>
          {renderCalendar()}
        </div>

        {value && (
          <div className={styles.clearContainer}>
            <button className={styles.clearBtn} onClick={handleClear}>
              清除选择
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
