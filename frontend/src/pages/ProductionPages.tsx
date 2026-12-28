import { PlusOutlined } from '@ant-design/icons';
import {
  Alert, App, Button, Card, Col, Descriptions, Drawer, Form, Input, InputNumber, Modal, Pagination,
  Popconfirm, Radio, Row, Select, Space, Table, Tabs, Typography,
} from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, patch, post, queryString, remove, type Page } from '../api';
import { useAuth } from '../auth';
import type {
  AssemblyInstance, ComponentInstance, Defect, LineInstance, Scheme, StationRecord, WorkOrder,
} from '../types';
import { StatusTag, useError } from '../utils';

const emptyPage = <T,>(): Page<T> => ({ items: [], total: 0, page: 1, page_size: 20 });

function useProductionList<T>(path: string) {
  const [data, setData] = useState<Page<T>>(emptyPage<T>);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const showError = useError();
  const load = useCallback(async (page = 1, term = search) => {
    setLoading(true);
    try { setData(await api(`${path}${queryString({ page, search: term, assembly_sn: path === '/station-records' ? term : undefined })}`)); }
    catch (error) { showError(error); }
    finally { setLoading(false); }
  }, [path, search, showError]);
  useEffect(() => { load(1, ''); }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  return { data, loading, search, setSearch, load };
}

function ListHeader({ search, setSearch, load, create }: { search: string; setSearch: (value: string) => void; load: (page?: number, term?: string) => void; create?: React.ReactNode }) {
  const { t } = useTranslation();
  return <div className="page-toolbar"><Input.Search allowClear value={search} onChange={(event) => setSearch(event.target.value)} onSearch={(value) => load(1, value)} placeholder={t('common.search')} style={{ width: 300 }} />{create}</div>;
}

function Footer<T>({ data, load }: { data: Page<T>; load: (page?: number) => void }) {
  const { t } = useTranslation();
  return <Pagination style={{ marginTop: 16 }} current={data.page} pageSize={data.page_size} total={data.total} onChange={load} showSizeChanger={false} showTotal={(total) => t('common.total', { count: total })} />;
}

export function ComponentPage() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const showError = useError();
  const { data, loading, search, setSearch, load } = useProductionList<ComponentInstance>('/component-instances');
  const [schemes, setSchemes] = useState<Scheme[]>([]);
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<ComponentInstance | null>(null);
  const [form] = Form.useForm();
  const mode = Form.useWatch('mode', form);
  const canWrite = can('admin', 'operator');
  useEffect(() => { api<Page<Scheme>>('/schemes/component?page_size=200&status=published').then((result) => setSchemes(result.items)).catch(showError); }, [showError]);
  const openDetail = async (id: number) => { try { setDetail(await api(`/component-instances/${id}`)); } catch (error) { showError(error); } };
  return <Card className="page-card" title={t('nav.componentInstances')}>
    <ListHeader search={search} setSearch={setSearch} load={load} create={canWrite && <Button type="primary" icon={<PlusOutlined />} onClick={() => { form.setFieldsValue({ mode: 'manual', quantity: 1 }); setOpen(true); }}>{t('common.create')}</Button>} />
    <Table rowKey="id" dataSource={data.items} loading={loading} pagination={false} columns={[
      { title: t('fields.serial'), dataIndex: 'sn' }, { title: t('fields.componentScheme'), dataIndex: 'component_scheme_code' },
      { title: t('common.name'), dataIndex: 'component_scheme_name' }, { title: t('common.status'), dataIndex: 'status', render: (value: string) => <StatusTag value={value} /> },
      { title: t('common.actions'), render: (_: unknown, item: ComponentInstance) => <Space><Button type="link" onClick={() => openDetail(item.id)}>{t('common.detail')}</Button>{canWrite && <Popconfirm title={t('common.confirmDelete')} onConfirm={() => remove(`/component-instances/${item.id}`).then(() => load()).catch(showError)}><Button type="link" danger>{t('common.delete')}</Button></Popconfirm>}</Space> },
    ]} />
    <Footer data={data} load={load} />
    <Modal title={t('nav.componentInstances')} open={open} onCancel={() => setOpen(false)} onOk={() => form.submit()} destroyOnHidden><Form form={form} layout="vertical" onFinish={async ({ mode: submitMode, ...values }) => {
      try { if (submitMode === 'batch') await post('/component-instances/batch', values); else await post('/component-instances', values); setOpen(false); await load(); }
      catch (error) { showError(error); }
    }}>
      <Form.Item name="mode"><Radio.Group options={[{ value: 'manual', label: t('fields.manualCreate') }, { value: 'batch', label: t('fields.batchCreate') }]} /></Form.Item>
      <Form.Item name="component_scheme_id" label={t('fields.componentScheme')} rules={[{ required: true }]}><Select showSearch optionFilterProp="label" options={schemes.map((item) => ({ value: item.id, label: `${item.code} ${item.version} - ${item.name}` }))} /></Form.Item>
      {mode === 'batch' ? <><Alert message={t('fields.batchHint')} type="info" style={{ marginBottom: 16 }} /><Form.Item name="quantity" label={t('common.quantity')} rules={[{ required: true }]}><InputNumber min={1} max={9999} style={{ width: '100%' }} /></Form.Item><Form.Item name="date" label={t('common.date')}><Input type="date" /></Form.Item></> : <Form.Item name="sn" label={t('fields.serial')} rules={[{ required: true, pattern: /.+-\d{8}-\d{4}$/ }]}><Input placeholder="PCA-20261228-0001" /></Form.Item>}
    </Form></Modal>
    <Drawer title={detail?.sn} open={Boolean(detail)} onClose={() => setDetail(null)} width={700}>
      <Descriptions bordered column={1} items={[{ key: 'scheme', label: t('fields.componentScheme'), children: `${detail?.component_scheme_code} - ${detail?.component_scheme_name}` }, { key: 'status', label: t('common.status'), children: detail && <StatusTag value={detail.status} /> }]} />
      <Typography.Title level={5} className="detail-section">{t('fields.binding')}</Typography.Title>
      <Table rowKey="id" dataSource={detail?.bindings} pagination={false} columns={[{ title: t('fields.assemblySn'), dataIndex: 'assembly_sn' }, { title: t('fields.stationInstance'), dataIndex: 'station_name' }, { title: t('common.time'), dataIndex: 'bound_at' }, { title: t('common.status'), dataIndex: 'active', render: (value: boolean) => <StatusTag value={value ? 'active' : 'inactive'} /> }]} />
    </Drawer>
  </Card>;
}

export function AssemblyPage() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const showError = useError();
  const { message } = App.useApp();
  const { data, loading, search, setSearch, load } = useProductionList<AssemblyInstance>('/assembly-instances');
  const [detail, setDetail] = useState<AssemblyInstance | null>(null);
  const [order, setOrder] = useState<WorkOrder | null>(null);
  const [bindOpen, setBindOpen] = useState(false);
  const [form] = Form.useForm();
  const openDetail = async (id: number) => {
    try {
      const assembly = await api<AssemblyInstance>(`/assembly-instances/${id}`);
      const workOrder = await api<WorkOrder>(`/work-orders/${assembly.work_order_id ?? ''}`);
      setDetail(assembly); setOrder(workOrder);
      const current = workOrder.route?.find((item) => item.sequence === assembly.current_sequence);
      form.setFieldsValue({ station_instance_id: current?.station_instance_id });
    } catch (error) { showError(error); }
  };
  const verify = async (kind: string, id: number) => {
    try { const result = await post<{ valid: boolean }>(`/records/${kind}/${id}/verify`, {}); result.valid ? message.success(t('fields.verified')) : message.error(t('fields.invalidSignature')); }
    catch (error) { showError(error); }
  };
  return <Card className="page-card" title={t('nav.assemblyInstances')}>
    <ListHeader search={search} setSearch={setSearch} load={load} />
    <Table rowKey="id" dataSource={data.items} loading={loading} pagination={false} columns={[
      { title: t('fields.serial'), dataIndex: 'sn' }, { title: t('fields.workOrder'), dataIndex: 'work_order_code' },
      { title: t('fields.assemblyScheme'), dataIndex: 'assembly_scheme_code' }, { title: t('fields.currentSequence'), dataIndex: 'current_sequence' },
      { title: t('common.status'), dataIndex: 'status', render: (value: string) => <StatusTag value={value} /> },
      { title: t('common.actions'), render: (_: unknown, item: AssemblyInstance) => <Button type="link" onClick={() => openDetail(item.id)}>{t('common.detail')}</Button> },
    ]} />
    <Footer data={data} load={load} />
    <Drawer title={detail?.sn} width={1000} open={Boolean(detail)} onClose={() => setDetail(null)} extra={can('admin', 'operator', 'repair') && detail?.status !== 'completed' && detail?.status !== 'defect' && <Button type="primary" onClick={() => setBindOpen(true)}>{t('fields.bind')}</Button>}>
      {detail && <Tabs items={[
        { key: 'trace', label: t('common.detail'), children: <><Descriptions bordered column={2} items={[{ key: 'order', label: t('fields.workOrder'), children: detail.work_order_code }, { key: 'scheme', label: t('fields.assemblyScheme'), children: detail.assembly_scheme_code }, { key: 'sequence', label: t('fields.currentSequence'), children: detail.current_sequence }, { key: 'status', label: t('common.status'), children: <StatusTag value={detail.status} /> }]} />
          <Typography.Title level={5} className="detail-section">{t('fields.binding')}</Typography.Title>
          <Table rowKey="id" dataSource={detail.bindings} pagination={false} columns={[{ title: t('fields.componentSn'), dataIndex: 'component_sn' }, { title: t('fields.componentScheme'), dataIndex: 'component_scheme_code' }, { title: t('fields.stationInstance'), dataIndex: 'station_name' }, { title: t('common.status'), dataIndex: 'active', render: (value: boolean) => <StatusTag value={value ? 'active' : 'inactive'} /> }, { title: t('common.actions'), render: (_: unknown, item) => can('admin', 'repair') && item.active && <Popconfirm title={t('fields.unbind')} onConfirm={() => post(`/bindings/${item.id}/unbind`, {}).then(() => openDetail(detail.id)).catch(showError)}><Button danger type="link">{t('fields.unbind')}</Button></Popconfirm> }]} />
        </> },
        { key: 'records', label: t('fields.stationRecords'), children: <Table rowKey="id" dataSource={detail.station_records} pagination={false} columns={[{ title: t('common.sequence'), dataIndex: 'sequence' }, { title: t('fields.stationInstance'), dataIndex: 'station_name' }, { title: t('fields.result'), dataIndex: 'result', render: (value: string) => <StatusTag value={value} /> }, { title: t('common.operator'), dataIndex: 'operator' }, { title: t('common.time'), dataIndex: 'created_at' }, { title: t('common.actions'), render: (_: unknown, item: StationRecord) => <Button type="link" onClick={() => verify('station', item.id)}>{t('fields.verify')}</Button> }]} /> },
        { key: 'defects', label: t('fields.defects'), children: <Table rowKey="id" dataSource={detail.defects} pagination={false} columns={[{ title: t('fields.defectType'), dataIndex: 'defect_type' }, { title: t('fields.phenomenon'), dataIndex: 'phenomenon' }, { title: t('common.status'), dataIndex: 'status', render: (value: string) => <StatusTag value={value} /> }]} /> },
        { key: 'completion', label: t('fields.completion'), children: detail.completion ? <><Descriptions bordered column={1} items={[{ key: 'time', label: t('common.time'), children: detail.completion.completed_at }, { key: 'key', label: t('kms.serial'), children: detail.completion.key_serial }, { key: 'signature', label: t('kms.signature'), children: <Typography.Text className="signature-text">{detail.completion.signature}</Typography.Text> }]} /><Button style={{ marginTop: 16 }} onClick={() => verify('completion', detail.completion!.id)}>{t('fields.verify')}</Button></> : <Alert message={t('common.notConfigured')} /> },
      ]} />}
      <Modal title={t('fields.bind')} open={bindOpen} onCancel={() => setBindOpen(false)} onOk={() => form.submit()} destroyOnHidden><Form form={form} layout="vertical" onFinish={async (values) => { try { await post(`/assembly-instances/${detail!.id}/bindings`, values); setBindOpen(false); await openDetail(detail!.id); } catch (error) { showError(error); } }}>
        <Form.Item name="component_sn" label={t('fields.componentSn')} rules={[{ required: true }]}><Input /></Form.Item><Form.Item name="station_instance_id" label={t('fields.stationInstance')} rules={[{ required: true }]}><Select options={(order?.route ?? []).map((item) => ({ value: item.station_instance_id, label: `${item.sequence}. ${item.station_name}` }))} /></Form.Item>
      </Form></Modal>
    </Drawer>
  </Card>;
}

export function WorkOrderPage() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const showError = useError();
  const { data, loading, search, setSearch, load } = useProductionList<WorkOrder>('/work-orders');
  const [schemes, setSchemes] = useState<Scheme[]>([]);
  const [lines, setLines] = useState<LineInstance[]>([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<WorkOrder | null>(null);
  const [detail, setDetail] = useState<WorkOrder | null>(null);
  const [form] = Form.useForm();
  const canEdit = can('admin', 'engineer');
  useEffect(() => {
    api<Page<Scheme>>('/schemes/assembly?page_size=200&status=published').then((result) => setSchemes(result.items)).catch(showError);
    api<Page<LineInstance>>('/line-instances?page_size=200').then((result) => setLines(result.items)).catch(showError);
  }, [showError]);
  const openForm = (item?: WorkOrder) => { setEditing(item ?? null); form.setFieldsValue(item ?? { planned_quantity: 1 }); setOpen(true); };
  const openDetail = async (id: number) => { try { setDetail(await api(`/work-orders/${id}`)); } catch (error) { showError(error); } };
  return <Card className="page-card" title={t('nav.workOrders')}>
    <Alert message={t('pages.workOrderHint')} type="info" showIcon style={{ marginBottom: 16 }} />
    <ListHeader search={search} setSearch={setSearch} load={load} create={canEdit && <Button type="primary" icon={<PlusOutlined />} onClick={() => openForm()}>{t('common.create')}</Button>} />
    <Table rowKey="id" dataSource={data.items} loading={loading} pagination={false} scroll={{ x: 1200 }} columns={[
      { title: t('common.code'), dataIndex: 'code' }, { title: t('fields.assemblyScheme'), dataIndex: 'assembly_scheme_code' }, { title: t('fields.lineInstance'), dataIndex: 'line_instance_code' },
      { title: t('fields.plannedQuantity'), dataIndex: 'planned_quantity' }, { title: t('fields.producedQuantity'), dataIndex: 'produced_quantity' }, { title: t('fields.plannedDate'), dataIndex: 'planned_date' },
      { title: t('common.status'), dataIndex: 'status', render: (value: string) => <StatusTag value={value} /> },
      { title: t('common.actions'), render: (_: unknown, item: WorkOrder) => <Space><Button type="link" onClick={() => openDetail(item.id)}>{t('common.detail')}</Button>{canEdit && item.status === 'draft' && <Button type="link" onClick={() => openForm(item)}>{t('common.edit')}</Button>}{can('admin', 'operator') && item.status === 'draft' && <Popconfirm title={t('fields.release')} onConfirm={() => post(`/work-orders/${item.id}/release`, {}).then(() => load()).catch(showError)}><Button type="link">{t('fields.release')}</Button></Popconfirm>}{canEdit && ['draft', 'released'].includes(item.status) && <Popconfirm title={t('status.cancelled')} onConfirm={() => patch(`/work-orders/${item.id}`, { status: 'cancelled' }).then(() => load()).catch(showError)}><Button danger type="link">{t('common.cancel')}</Button></Popconfirm>}</Space> },
    ]} />
    <Footer data={data} load={load} />
    <Modal title={t('nav.workOrders')} open={open} onCancel={() => setOpen(false)} onOk={() => form.submit()} destroyOnHidden><Form form={form} layout="vertical" onFinish={async (values) => { try { if (editing) await patch(`/work-orders/${editing.id}`, values); else await post('/work-orders', values); setOpen(false); await load(); } catch (error) { showError(error); } }}>
      <Form.Item name="code" label={t('common.code')} rules={[{ required: true }]}><Input /></Form.Item><Form.Item name="assembly_scheme_id" label={t('fields.assemblyScheme')} rules={[{ required: true }]}><Select showSearch optionFilterProp="label" options={schemes.map((item) => ({ value: item.id, label: `${item.code} ${item.version} - ${item.name}` }))} /></Form.Item><Form.Item name="line_instance_id" label={t('fields.lineInstance')} rules={[{ required: true }]}><Select options={lines.map((item) => ({ value: item.id, label: `${item.code} - ${item.name}` }))} /></Form.Item><Row gutter={16}><Col span={12}><Form.Item name="planned_quantity" label={t('fields.plannedQuantity')} rules={[{ required: true }]}><InputNumber min={1} max={9999} style={{ width: '100%' }} /></Form.Item></Col><Col span={12}><Form.Item name="planned_date" label={t('fields.plannedDate')} rules={[{ required: true }]}><Input type="date" /></Form.Item></Col></Row>
    </Form></Modal>
    <Drawer title={detail?.code} width={1000} open={Boolean(detail)} onClose={() => setDetail(null)}><Tabs items={[
      { key: 'summary', label: t('common.detail'), children: <><Descriptions bordered column={2} items={[{ key: 'scheme', label: t('fields.assemblyScheme'), children: detail?.assembly_scheme_name }, { key: 'line', label: t('fields.lineInstance'), children: detail?.line_instance_code }, { key: 'quantity', label: t('fields.plannedQuantity'), children: detail?.planned_quantity }, { key: 'status', label: t('common.status'), children: detail && <StatusTag value={detail.status} /> }]} /><Typography.Title level={5} className="detail-section">{t('fields.route')}</Typography.Title><Table rowKey="station_instance_id" dataSource={detail?.route} pagination={false} columns={[{ title: t('common.sequence'), dataIndex: 'sequence' }, { title: t('common.code'), dataIndex: 'station_code' }, { title: t('common.name'), dataIndex: 'station_name' }, { title: t('fields.requireBom'), dataIndex: 'require_bom', render: (value: boolean) => value ? t('common.yes') : t('common.no') }]} /></> },
      { key: 'assemblies', label: t('nav.assemblyInstances'), children: <Table rowKey="id" dataSource={detail?.assemblies} pagination={false} columns={[{ title: t('fields.serial'), dataIndex: 'sn' }, { title: t('fields.currentSequence'), dataIndex: 'current_sequence' }, { title: t('common.status'), dataIndex: 'status', render: (value: string) => <StatusTag value={value} /> }]} /> },
      { key: 'bom', label: t('fields.bom'), children: <Table rowKey="component_scheme_id" dataSource={detail?.bom} pagination={false} columns={[{ title: t('common.code'), dataIndex: 'component_scheme_code' }, { title: t('common.name'), dataIndex: 'component_scheme_name' }, { title: t('common.quantity'), dataIndex: 'quantity' }]} /> },
    ]} /></Drawer>
  </Card>;
}

export function PassPage() {
  const { t } = useTranslation();
  const showError = useError();
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [assembly, setAssembly] = useState<AssemblyInstance | null>(null);
  const [order, setOrder] = useState<WorkOrder | null>(null);
  const [loading, setLoading] = useState(false);
  const result = Form.useWatch('result', form);
  const loadAssembly = async (sn: string) => {
    if (!sn) return;
    try {
      const list = await api<Page<AssemblyInstance>>(`/assembly-instances${queryString({ search: sn, page_size: 1 })}`);
      const found = list.items.find((item) => item.sn === sn);
      if (!found) throw new Error('not found');
      const full = await api<AssemblyInstance>(`/assembly-instances/${found.id}`);
      const workOrder = await api<WorkOrder>(`/work-orders/${found.work_order_id ?? ''}`);
      setAssembly(full); setOrder(workOrder);
      form.setFieldsValue({ station_instance_id: workOrder.route?.find((item) => item.sequence === full.current_sequence)?.station_instance_id });
    } catch (error) { showError(error); }
  };
  return <Card className="page-card" title={t('nav.pass')} style={{ maxWidth: 800 }}>
    <Alert message={t('pages.passHint')} type="info" showIcon style={{ marginBottom: 24 }} />
    {assembly && <Descriptions bordered size="small" column={2} style={{ marginBottom: 24 }} items={[{ key: 'order', label: t('fields.workOrder'), children: assembly.work_order_code }, { key: 'status', label: t('common.status'), children: <StatusTag value={assembly.status} /> }, { key: 'sequence', label: t('fields.currentSequence'), children: assembly.current_sequence }, { key: 'line', label: t('fields.lineInstance'), children: order?.line_instance_code }]} />}
    <Form form={form} layout="vertical" initialValues={{ result: 'pass' }} onFinish={async (values) => { setLoading(true); try { await post('/production/pass', values); message.success(t('common.success')); form.resetFields(['remark', 'defect_type', 'phenomenon']); await loadAssembly(values.assembly_sn); } catch (error) { showError(error); } finally { setLoading(false); } }}>
      <Form.Item name="assembly_sn" label={t('fields.assemblySn')} rules={[{ required: true }]}><Input.Search enterButton={t('common.search')} onSearch={loadAssembly} /></Form.Item>
      <Form.Item name="station_instance_id" label={t('fields.stationInstance')} rules={[{ required: true }]}><Select options={(order?.route ?? []).map((item) => ({ value: item.station_instance_id, label: `${item.sequence}. ${item.station_name}` }))} /></Form.Item>
      <Form.Item name="result" label={t('fields.result')} rules={[{ required: true }]}><Radio.Group options={[{ value: 'pass', label: t('fields.pass') }, { value: 'fail', label: t('fields.fail') }]} /></Form.Item>
      {result === 'fail' && <><Form.Item name="defect_type" label={t('fields.defectType')} rules={[{ required: true }]}><Input /></Form.Item><Form.Item name="phenomenon" label={t('fields.phenomenon')} rules={[{ required: true }]}><Input.TextArea /></Form.Item></>}
      <Form.Item name="remark" label={t('common.remark')}><Input.TextArea /></Form.Item><Button type="primary" htmlType="submit" loading={loading}>{t('nav.pass')}</Button>
    </Form>
  </Card>;
}

export function DefectPage() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const showError = useError();
  const { data, loading, search, setSearch, load } = useProductionList<Defect>('/defects');
  const [detail, setDetail] = useState<Defect | null>(null);
  const [repairOpen, setRepairOpen] = useState(false);
  const [form] = Form.useForm();
  const openDetail = async (id: number) => { try { setDetail(await api(`/defects/${id}`)); } catch (error) { showError(error); } };
  return <Card className="page-card" title={t('nav.defects')}>
    <ListHeader search={search} setSearch={setSearch} load={load} />
    <Table rowKey="id" dataSource={data.items} loading={loading} pagination={false} columns={[
      { title: t('fields.assemblySn'), dataIndex: 'assembly_sn' }, { title: t('fields.stationInstance'), dataIndex: 'station_name' }, { title: t('fields.defectType'), dataIndex: 'defect_type' }, { title: t('fields.phenomenon'), dataIndex: 'phenomenon', ellipsis: true }, { title: t('common.status'), dataIndex: 'status', render: (value: string) => <StatusTag value={value} /> },
      { title: t('common.actions'), render: (_: unknown, item: Defect) => <Space><Button type="link" onClick={() => openDetail(item.id)}>{t('common.detail')}</Button>{can('admin', 'repair') && item.status === 'open' && <Button type="link" onClick={() => { setDetail(item); setRepairOpen(true); }}>{t('fields.repair')}</Button>}</Space> },
    ]} />
    <Footer data={data} load={load} />
    <Drawer title={detail?.assembly_sn} open={Boolean(detail) && !repairOpen} onClose={() => setDetail(null)} width={700}><Descriptions bordered column={1} items={[{ key: 'type', label: t('fields.defectType'), children: detail?.defect_type }, { key: 'phenomenon', label: t('fields.phenomenon'), children: detail?.phenomenon }, { key: 'status', label: t('common.status'), children: detail && <StatusTag value={detail.status} /> }]} /><Typography.Title level={5} className="detail-section">{t('fields.repairs')}</Typography.Title><Table rowKey="id" dataSource={detail?.repairs} pagination={false} columns={[{ title: t('fields.reason'), dataIndex: 'reason' }, { title: t('fields.action'), dataIndex: 'action' }, { title: t('common.operator'), dataIndex: 'operator' }, { title: t('common.time'), dataIndex: 'created_at' }]} /></Drawer>
    <Modal title={t('fields.repair')} open={repairOpen} onCancel={() => setRepairOpen(false)} onOk={() => form.submit()} destroyOnHidden><Form form={form} layout="vertical" initialValues={{ close: true }} onFinish={async (values) => { try { await post(`/defects/${detail!.id}/repairs`, values); setRepairOpen(false); setDetail(null); form.resetFields(); await load(); } catch (error) { showError(error); } }}><Form.Item name="reason" label={t('fields.reason')} rules={[{ required: true }]}><Input.TextArea /></Form.Item><Form.Item name="action" label={t('fields.action')} rules={[{ required: true }]}><Input.TextArea /></Form.Item><Form.Item name="close" label={t('fields.repairAndClose')}><Radio.Group options={[{ value: true, label: t('common.yes') }, { value: false, label: t('common.no') }]} /></Form.Item></Form></Modal>
  </Card>;
}

export function RecordsPage() {
  const { t } = useTranslation();
  const { message } = App.useApp();
  const showError = useError();
  const { data, loading, search, setSearch, load } = useProductionList<StationRecord>('/station-records');
  const [detail, setDetail] = useState<StationRecord | null>(null);
  const verify = async (id: number) => { try { const result = await post<{ valid: boolean }>(`/records/station/${id}/verify`, {}); result.valid ? message.success(t('fields.verified')) : message.error(t('fields.invalidSignature')); } catch (error) { showError(error); } };
  return <Card className="page-card" title={t('nav.records')}>
    <ListHeader search={search} setSearch={setSearch} load={load} />
    <Table rowKey="id" dataSource={data.items} loading={loading} pagination={false} columns={[
      { title: t('fields.assemblySn'), dataIndex: 'assembly_sn' }, { title: t('fields.stationInstance'), dataIndex: 'station_name' }, { title: t('fields.result'), dataIndex: 'result', render: (value: string) => <StatusTag value={value} /> }, { title: t('common.operator'), dataIndex: 'operator' }, { title: t('common.time'), dataIndex: 'created_at' },
      { title: t('common.actions'), render: (_: unknown, item: StationRecord) => <Space><Button type="link" onClick={() => setDetail(item)}>{t('common.detail')}</Button><Button type="link" onClick={() => verify(item.id)}>{t('fields.verify')}</Button></Space> },
    ]} />
    <Footer data={data} load={load} />
    <Drawer title={t('nav.records')} open={Boolean(detail)} onClose={() => setDetail(null)} width={700}><Descriptions bordered column={1} items={[{ key: 'sn', label: t('fields.assemblySn'), children: detail?.assembly_sn }, { key: 'key', label: t('kms.serial'), children: detail?.key_serial }, { key: 'payload', label: 'Payload', children: detail?.payload }, { key: 'signature', label: t('kms.signature'), children: <Typography.Text className="signature-text">{detail?.signature}</Typography.Text> }]} /></Drawer>
  </Card>;
}
