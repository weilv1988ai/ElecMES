import {
  AppstoreOutlined, ControlOutlined, DashboardOutlined, DeploymentUnitOutlined,
  KeyOutlined, LogoutOutlined, PartitionOutlined, SettingOutlined, ToolOutlined, UserOutlined,
} from '@ant-design/icons';
import { Avatar, Button, Dropdown, Layout, Menu, Select, Space, Spin } from 'antd';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './auth';
import type { Role } from './types';

const { Header, Sider, Content } = Layout;

export default function MainLayout() {
  const { user, logout, can, loading } = useAuth();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);

  if (loading) return <div className="login-page"><Spin size="large" /></div>;
  if (!user) return <Navigate to="/login" replace />;

  const item = (key: string, label: string, icon?: React.ReactNode, roles: Role[] = ['admin', 'engineer', 'operator', 'repair', 'viewer']) => (
    can(...roles) ? { key, label, icon, onClick: () => navigate(key) } : null
  );
  const items = [
    item('/dashboard', t('nav.dashboard'), <DashboardOutlined />),
    {
      key: 'assembly', label: t('nav.assembly'), icon: <DeploymentUnitOutlined />,
      children: [
        item('/assembly/categories', t('nav.assemblyCategories')),
        item('/assembly/schemes', t('nav.assemblySchemes')),
        item('/assembly/instances', t('nav.assemblyInstances')),
      ].filter(Boolean),
    },
    {
      key: 'component', label: t('nav.component'), icon: <AppstoreOutlined />,
      children: [
        item('/component/categories', t('nav.componentCategories')),
        item('/component/schemes', t('nav.componentSchemes')),
        item('/component/instances', t('nav.componentInstances')),
      ].filter(Boolean),
    },
    {
      key: 'line', label: t('nav.line'), icon: <PartitionOutlined />,
      children: [item('/line/schemes', t('nav.lineSchemes')), item('/line/instances', t('nav.lineInstances'))].filter(Boolean),
    },
    {
      key: 'station', label: t('nav.station'), icon: <ControlOutlined />,
      children: [item('/station/schemes', t('nav.stationSchemes')), item('/station/instances', t('nav.stationInstances'))].filter(Boolean),
    },
    {
      key: 'production', label: t('nav.production'), icon: <ToolOutlined />,
      children: [
        item('/production/orders', t('nav.workOrders')),
        item('/production/pass', t('nav.pass'), undefined, ['admin', 'operator']),
        item('/production/defects', t('nav.defects')),
        item('/production/records', t('nav.records')),
      ].filter(Boolean),
    },
    item('/kms', t('nav.kms'), <KeyOutlined />, ['admin']),
    item('/users', t('nav.users'), <SettingOutlined />, ['admin']),
  ].filter((entry) => entry && (!('children' in entry) || entry.children.length > 0));

  return (
    <Layout className="app-layout">
      <Sider className="app-sider" width={248} collapsible collapsed={collapsed} onCollapse={setCollapsed} theme="light">
        <div style={{ padding: 20, overflow: 'hidden', whiteSpace: 'nowrap' }}>
          <span className="app-brand">{collapsed ? 'EM' : t('app.name')}</span>
        </div>
        <Menu mode="inline" items={items as never[]} selectedKeys={[location.pathname]} defaultOpenKeys={['assembly', 'component', 'line', 'station', 'production']} />
      </Sider>
      <Layout>
        <Header className="app-header">
          <div>
            <div style={{ fontWeight: 600 }}>{t('app.subtitle')}</div>
          </div>
          <Space size="middle">
            <Select
              aria-label="Language"
              value={i18n.language}
              style={{ width: 132 }}
              onChange={(locale) => {
                i18n.changeLanguage(locale);
                localStorage.setItem('elecmes.locale', locale);
              }}
              options={[{ value: 'zh-CN', label: '简体中文' }, { value: 'en-US', label: 'English' }]}
            />
            <Dropdown menu={{ items: [{ key: 'logout', icon: <LogoutOutlined />, label: t('nav.logout'), onClick: () => logout() }] }}>
              <Button type="text"><Space><Avatar size="small" icon={<UserOutlined />} />{user.display_name}</Space></Button>
            </Dropdown>
          </Space>
        </Header>
        <Content className="app-content"><Outlet /></Content>
      </Layout>
    </Layout>
  );
}
