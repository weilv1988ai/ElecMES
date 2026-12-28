import { App, Tag } from 'antd';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from './api';

const colors: Record<string, string> = {
  published: 'green', active: 'green', released: 'blue', completed: 'green', closed: 'green', available: 'green', pass: 'green',
  draft: 'default', pending: 'default', archived: 'default', inactive: 'default', cancelled: 'default',
  in_progress: 'processing', bound: 'processing', defect: 'warning', open: 'warning', hold: 'warning', fail: 'error',
};

export function StatusTag({ value }: { value: string }) {
  const { t } = useTranslation();
  return <Tag color={colors[value] ?? 'default'}>{t(`status.${value}`, { defaultValue: value })}</Tag>;
}

export function useError() {
  const { message } = App.useApp();
  const { t } = useTranslation();
  return useCallback((error: unknown) => {
    if (error instanceof ApiError) {
      message.error(t(`errors.${error.code}`, { defaultValue: error.message }));
    } else {
      message.error(t('errors.REQUEST_FAILED'));
    }
  }, [message, t]);
}

export function boolText(value: boolean) {
  return value ? '✓' : '—';
}

export function base64Encode(value: string) {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

export function base64Decode(value: string) {
  const binary = atob(value);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
