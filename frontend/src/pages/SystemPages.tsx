import { LockOutlined, UserOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Col, Form, Input, Modal, Pagination, Row, Select, Space, Statistic, Switch, Table, Typography } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate } from 'react-router-dom';
import { api, patch, post, queryString, type Page } from '../api';
import { useAuth } from '../auth';
import type { Role, User } from '../types';
import { StatusTag, useError } from '../utils';

export function LoginPage() {
  const { user, login } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const showError = useError();
  const [loading, setLoading] = useState(false);
  if (user) return <Navigate to="/dashboard" replace />;

  return (
    <div className="login-page">
      <Card className="login-card">
        <div className="login-title">
          <Typography.Title level={2}>{t('app.name')}</Typography.Title>
          <Typography.Text type="secondary">{t('app.subtitle')}</Typography.Text>
        </div>
        <Form layout="vertical" onFinish={async (values) => {
          setLoading(true);
          try { await login(values.username, values.password); navigate('/dashboard'); }
          catch (error) { showError(error); }
          finally { setLoading(false); }
        }}>
          <Typography.Title level={4}>{t('pages.login')}</Typography.Title>
          <Form.Item name="username" label={t('fields.username')} rules={[{ required: true }]}><Input prefix={<UserOutlined />} autoFocus /></Form.Item>
          <Form.Item name="password" label={t('fields.password')} rules={[{ required: true }]}><Input.Password prefix={<LockOutlined />} /></Form.Item>
          <Button type="primary" htmlType="submit" block size="large" loading={loading}>{t('pages.login')}</Button>
        </Form>
      </Card>
    </div>
  );
}

interface DashboardData {
  work_orders: Record<string, number>;
  assemblies: Record<string, number>;
  open_defects: number;
  today_station_records: number;
}

export function DashboardPage() {
  const { t } = useTranslation();
  const [data, setData] = useState<DashboardData | null>(null);
  const showError = useError();
  useEffect(() => { api<DashboardData>('/dashboard').then(setData).catch(showError); }, [showError]);
  const cards = [
    { title: t('pages.activeOrders'), value: (data?.work_orders.released ?? 0) + (data?.work_orders.in_progress ?? 0) },
    { title: t('pages.completedAssemblies'), value: data?.assemblies.completed ?? 0 },
    { title: t('pages.openDefects'), value: data?.open_defects ?? 0 },
    { title: t('pages.todayPasses'), value: data?.today_station_records ?? 0 },
  ];
  return (
    <div className="page-card">
      <Typography.Title level={3}>{t('pages.dashboard')}</Typography.Title>
      <Row gutter={[16, 16]}>{cards.map((card) => <Col xs={24} sm={12} xl={6} key={card.title}><Card><Statistic title={card.title} value={card.value} /></Card></Col>)}</Row>
      <Card title={t('nav.assemblyInstances')} style={{ marginTop: 16 }}>
        <Space wrap>{Object.entries(data?.assemblies ?? {}).map(([key, value]) => <Statistic key={key} title={t(`status.${key}`)} value={value} />)}</Space>
      </Card>
    </div>
  );
}

const emptyUser = { username: '', display_name: '', role: 'viewer', active: true };

export function UsersPage() {
  const { t } = useTranslation();
  const showError = useError();
  const [data, setData] = useState<Page<User>>({ items: [], total: 0, page: 1, page_size: 20 });
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [form] = Form.useForm();
  const roles: Role[] = ['admin', 'engineer', 'operator', 'repair', 'viewer'];

  const load = useCallback(async (page = 1) => {
    setLoading(true);
    try { setData(await api(`/auth/users${queryString({ page })}`)); }
    catch (error) { showError(error); }
    finally { setLoading(false); }
  }, [showError]);
  useEffect(() => { load(); }, [load]);

  const openForm = (user?: User) => {
    setEditing(user ?? null);
    form.setFieldsValue(user ? { ...user, password: '' } : emptyUser);
    setOpen(true);
  };

  return (
    <Card className="page-card" title={t('nav.users')}>
      <Alert message={t('pages.userHint')} type="info" showIcon style={{ marginBottom: 16 }} />
      <div className="page-toolbar"><span /><Button type="primary" onClick={() => openForm()}>{t('common.create')}</Button></div>
      <Table rowKey="id" loading={loading} dataSource={data.items} pagination={false} columns={[
        { title: t('fields.username'), dataIndex: 'username' },
        { title: t('fields.displayName'), dataIndex: 'display_name' },
        { title: t('fields.role'), dataIndex: 'role', render: (role: Role) => t(`roles.${role}`) },
        { title: t('common.status'), dataIndex: 'active', render: (active: boolean) => <StatusTag value={active ? 'active' : 'inactive'} /> },
        { title: t('common.actions'), render: (_, user) => <Button type="link" onClick={() => openForm(user)}>{t('common.edit')}</Button> },
      ]} />
      <Pagination style={{ marginTop: 16 }} current={data.page} pageSize={data.page_size} total={data.total} onChange={load} showTotal={(total) => t('common.total', { count: total })} />
      <Modal title={editing ? t('common.edit') : t('common.create')} open={open} onCancel={() => setOpen(false)} onOk={() => form.submit()} destroyOnHidden>
        <Form form={form} layout="vertical" onFinish={async (values) => {
          try {
            if (editing) await patch(`/auth/users/${editing.id}`, values); else await post('/auth/users', values);
            setOpen(false); await load();
          } catch (error) { showError(error); }
        }}>
          {!editing && <Form.Item name="username" label={t('fields.username')} rules={[{ required: true }]}><Input /></Form.Item>}
          <Form.Item name="display_name" label={t('fields.displayName')} rules={[{ required: true }]}><Input /></Form.Item>
          <Form.Item name="password" label={t('fields.password')} rules={editing ? [] : [{ required: true, min: 8 }]}><Input.Password /></Form.Item>
          <Form.Item name="role" label={t('fields.role')} rules={[{ required: true }]}><Select options={roles.map((role) => ({ value: role, label: t(`roles.${role}`) }))} /></Form.Item>
          <Form.Item name="active" label={t('common.status')} valuePropName="checked"><Switch /></Form.Item>
        </Form>
      </Modal>
    </Card>
  );
}
