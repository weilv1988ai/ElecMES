import { KeyOutlined, PlusOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Col, Form, Input, Modal, Row, Select, Switch, Table, Tabs, Tag, Typography } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, patch, post, type Page } from '../api';
import type { KmsKey } from '../types';
import { base64Encode, useError } from '../utils';

type Operation = 'encrypt' | 'decrypt' | 'sign' | 'verify';

export default function KmsPage() {
  const { t } = useTranslation();
  const showError = useError();
  const [keys, setKeys] = useState<KmsKey[]>([]);
  const [loading, setLoading] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const [createForm] = Form.useForm();
  const [operationForm] = Form.useForm();
  const operation = Form.useWatch('operation', operationForm) as Operation | undefined;

  const load = useCallback(async () => {
    setLoading(true);
    try { const data = await api<Page<KmsKey>>('/kms/keys?page_size=200'); setKeys(data.items); }
    catch (error) { showError(error); }
    finally { setLoading(false); }
  }, [showError]);
  useEffect(() => { load(); }, [load]);

  const keyOptions = (purpose?: 'encryption' | 'signing') => keys.filter((key) => key.enabled && (!purpose || key.purpose === purpose)).map((key) => ({ value: key.serial, label: `${key.serial} - ${key.name}` }));
  const submitOperation = async (values: Record<string, string>) => {
    const action = values.operation as Operation;
    const body: Record<string, string> = { key_serial: values.key_serial };
    if (action === 'decrypt') {
      body.nonce = values.nonce;
      body.ciphertext = values.ciphertext;
    } else {
      body.data = base64Encode(values.data);
      if (action === 'verify') body.signature = values.signature;
    }
    try { setResult(await post(`/kms/${action}`, body)); }
    catch (error) { showError(error); setResult(null); }
  };

  return <div className="page-card">
    <Alert message={t('pages.kmsHint')} type="info" showIcon style={{ marginBottom: 16 }} />
    <Tabs items={[
      { key: 'operations', label: t('kms.operations'), children: <Row gutter={16}><Col xs={24} lg={12}><Card title={t('kms.operations')}><Form form={operationForm} layout="vertical" initialValues={{ operation: 'encrypt' }} onFinish={submitOperation} onValuesChange={(changed) => {
        if (changed.operation) {
          operationForm.setFieldsValue({ key_serial: undefined });
          setResult(null);
        }
      }}>
        <Form.Item name="operation" label={t('common.actions')} rules={[{ required: true }]}><Select options={(['encrypt', 'decrypt', 'sign', 'verify'] as Operation[]).map((value) => ({ value, label: t(`kms.${value}`) }))} /></Form.Item>
        <Form.Item name="key_serial" label={t('kms.serial')} rules={[{ required: true }]}><Select showSearch optionFilterProp="label" placeholder={t('kms.selectKey')} options={keyOptions(operation === 'encrypt' || operation === 'decrypt' ? 'encryption' : 'signing')} /></Form.Item>
        {operation === 'decrypt' ? <><Form.Item name="nonce" label={t('kms.nonce')} rules={[{ required: true }]}><Input.TextArea rows={2} /></Form.Item><Form.Item name="ciphertext" label={t('kms.ciphertext')} rules={[{ required: true }]}><Input.TextArea rows={5} /></Form.Item></> : <Form.Item name="data" label={t('kms.textData')} rules={[{ required: true }]}><Input.TextArea rows={5} /></Form.Item>}
        {operation === 'verify' && <Form.Item name="signature" label={t('kms.signature')} rules={[{ required: true }]}><Input.TextArea rows={3} /></Form.Item>}
        <Button type="primary" htmlType="submit" icon={<KeyOutlined />}>{operation ? t(`kms.${operation}`) : t('common.actions')}</Button>
      </Form></Card></Col><Col xs={24} lg={12}><Card title={t('kms.result')}>
        {result ? <>
          {operation === 'verify' && <Alert type={result.valid ? 'success' : 'error'} message={result.valid ? t('kms.valid') : t('kms.invalid')} showIcon style={{ marginBottom: 16 }} />}
          {typeof result.text === 'string' && <Alert type="success" message={t('kms.plaintext')} description={<Typography.Text copyable>{result.text}</Typography.Text>} style={{ marginBottom: 16 }} />}
          <Typography.Paragraph copyable={{ text: JSON.stringify(result, null, 2) }}><pre className="kms-result">{JSON.stringify(result, null, 2)}</pre></Typography.Paragraph>
        </> : <Typography.Text type="secondary">{t('common.notConfigured')}</Typography.Text>}
      </Card></Col></Row> },
      { key: 'keys', label: t('kms.keys'), children: <Card title={t('kms.keys')} extra={<Button type="primary" icon={<PlusOutlined />} onClick={() => { createForm.setFieldsValue({ purpose: 'encryption' }); setCreateOpen(true); }}>{t('kms.createKey')}</Button>}>
        <Table rowKey="id" dataSource={keys} loading={loading} pagination={false} columns={[
          { title: t('kms.serial'), dataIndex: 'serial' }, { title: t('common.name'), dataIndex: 'name' },
          { title: t('kms.purpose'), dataIndex: 'purpose', render: (value: string) => <Tag>{t(`kms.${value}`)}</Tag> },
          { title: t('kms.algorithm'), dataIndex: 'algorithm' },
          { title: t('common.status'), dataIndex: 'enabled', render: (value: boolean, item: KmsKey) => <Switch checked={value} onChange={(enabled) => patch(`/kms/keys/${item.id}`, { enabled }).then(load).catch(showError)} /> },
          { title: t('kms.publicKey'), dataIndex: 'public_key', render: (value: string) => value ? <Typography.Text copyable={{ text: value }} ellipsis style={{ maxWidth: 220 }}>{value}</Typography.Text> : '—' },
        ]} />
      </Card> },
    ]} />
    <Modal title={t('kms.createKey')} open={createOpen} onCancel={() => setCreateOpen(false)} onOk={() => createForm.submit()} destroyOnHidden><Form form={createForm} layout="vertical" onFinish={async (values) => { try { await post('/kms/keys', values); setCreateOpen(false); await load(); } catch (error) { showError(error); } }}>
      <Form.Item name="serial" label={t('kms.serial')}><Input placeholder={t('common.optional')} /></Form.Item><Form.Item name="name" label={t('common.name')} rules={[{ required: true }]}><Input /></Form.Item><Form.Item name="purpose" label={t('kms.purpose')} rules={[{ required: true }]}><Select options={[{ value: 'encryption', label: t('kms.encryption') }, { value: 'signing', label: t('kms.signing') }]} /></Form.Item>
    </Form></Modal>
  </div>;
}
