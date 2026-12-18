import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X } from 'lucide-react';

export default function Modal({ isOpen, onClose, title, subtitle, children, size = 'md', headerActions, variant = 'default' }) {
  const sizes = {
    sm: 'max-w-sm',
    md: 'max-w-lg',
    lg: 'max-w-2xl',
    xl: 'max-w-4xl',
    '2xl': 'max-w-5xl',
    full: 'max-w-6xl',
  };
  const apple = variant === 'apple';

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className={`fixed inset-0 ${apple ? 'bg-black/30 backdrop-blur-md' : 'bg-slate-900/40 backdrop-blur-[2px]'}`}
            onClick={onClose}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 12 }}
            className={`relative w-full ${sizes[size]} max-h-[92dvh] overflow-hidden z-10 ${
              apple
                ? 'bg-[#f5f5f7] rounded-t-[22px] sm:rounded-[22px] shadow-[0_24px_80px_rgba(0,0,0,0.28)] border border-black/5'
                : 'bg-white dark:bg-gray-800 rounded-t-2xl sm:rounded-xl shadow-xl border border-blue-100 dark:border-gray-700'
            }`}
          >
            <div className={`flex items-start justify-between gap-3 px-5 ${
              apple
                ? 'py-3.5 border-b border-black/5 bg-transparent'
                : 'py-4 border-b border-blue-100/80 bg-gradient-to-r from-white to-blue-50/50 dark:from-gray-800 dark:to-gray-800'
            }`}
            >
              <div className="min-w-0">
                <h2 className={`${apple ? 'text-[17px] font-semibold text-[#1d1d1f] tracking-[-0.02em]' : 'text-base font-semibold text-slate-800 dark:text-white tracking-tight'}`}>{title}</h2>
                {subtitle && <p className={`${apple ? 'text-[12px] text-[#6e6e73] mt-0.5' : 'text-xs text-slate-500 mt-0.5'}`}>{subtitle}</p>}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {headerActions}
                <button
                  type="button"
                  onClick={onClose}
                  className={apple
                    ? 'h-7 w-7 grid place-items-center rounded-full bg-[#e8e8ed] text-[#1d1d1f] hover:bg-[#d2d2d7] transition-colors'
                    : 'p-1.5 text-slate-400 hover:text-slate-700 hover:bg-blue-50 dark:hover:bg-gray-700 rounded-lg transition-colors'}
                >
                  <X size={apple ? 14 : 18} />
                </button>
              </div>
            </div>
            <div className="overflow-y-auto max-h-[calc(92dvh-88px)]">
              {children}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
