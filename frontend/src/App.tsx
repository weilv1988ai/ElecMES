import { App as AntApp, ConfigProvider, theme } from 'antd';
import enUS from 'antd/es/locale/en_US';
import zhCN from 'antd/es/locale/zh_CN';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth';
import MainLayout from './Layout';
import type { Role } from './types';
import { CategoryPage, SchemePage, StationSchemePage, LineSchemePage, LineInstancePage, StationInstancePage } from './pages/CatalogPages';
import { LoginPage, DashboardPage, UsersPage } from './pages/SystemPages';
import { AssemblyPage, ComponentPage, WorkOrderPage, PassPage, DefectPage, RecordsPage } from './pages/ProductionPages';
import KmsPage from './pages/KmsPage';

function RequireRoles({ roles, children }: { roles: Role[]; children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return roles.includes(user.role) ? children : <Navigate to="/dashboard" replace />;
}

function LocalizedApp() {
  const { i18n } = useTranslation();
  useEffect(() => {
    document.documentElement.lang = i18n.language;
    dayjs.locale(i18n.language === 'zh-CN' ? 'zh-cn' : 'en');
  }, [i18n.language]);

  return (
    <ConfigProvider
      locale={i18n.language === 'zh-CN' ? zhCN : enUS}
      theme={{ algorithm: theme.defaultAlgorithm, token: { colorPrimary: '#1677ff', borderRadius: 6, colorBgLayout: '#f5f5f5' } }}
    >
      <AntApp>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route element={<MainLayout />}>
                <Route path="/dashboard" element={<DashboardPage />} />
                <Route path="/assembly/categories" element={<CategoryPage kind="assembly" />} />
                <Route path="/component/categories" element={<CategoryPage kind="component" />} />
                <Route path="/assembly/schemes" element={<SchemePage kind="assembly" />} />
                <Route path="/component/schemes" element={<SchemePage kind="component" />} />
                <Route path="/assembly/instances" element={<AssemblyPage />} />
                <Route path="/component/instances" element={<ComponentPage />} />
                <Route path="/station/schemes" element={<StationSchemePage />} />
                <Route path="/station/instances" element={<StationInstancePage />} />
                <Route path="/line/schemes" element={<LineSchemePage />} />
                <Route path="/line/instances" element={<LineInstancePage />} />
                <Route path="/production/orders" element={<WorkOrderPage />} />
                <Route path="/production/pass" element={<RequireRoles roles={['admin', 'operator']}><PassPage /></RequireRoles>} />
                <Route path="/production/defects" element={<DefectPage />} />
                <Route path="/production/records" element={<RecordsPage />} />
                <Route path="/kms" element={<RequireRoles roles={['admin']}><KmsPage /></RequireRoles>} />
                <Route path="/users" element={<RequireRoles roles={['admin']}><UsersPage /></RequireRoles>} />
              </Route>
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </AntApp>
    </ConfigProvider>
  );
}

export default LocalizedApp;
