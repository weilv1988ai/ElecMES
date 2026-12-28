import { ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import {
  Alert, Button, Card, Col, Descriptions, Drawer, Form, Input, InputNumber, Modal, Pagination,
  Popconfirm, Row, Select, Space, Switch, Table, Tag, Typography,
} from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, patch, post, put, queryString, remove, type Page } from '../api';
import { useAuth } from '../auth';
import type { Category, LineInstance, LineScheme, Scheme, StationInstance, StationScheme } from '../types';
import { StatusTag, useError } from '../utils';

const emptyPage = <T,>(): Page<T> => ({ items: [], total: 0, page: 1, page_size: 20 });

function useList<T>(path: string) {
  const [data, setData] = useState<Page<T>>(emptyPage<T>);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const showError = useError();
  const load = useCallback(async (page = 1, term = search) => {
    setLoading(true);
    try { setData(await api(`${path}${queryString({ page, search: term })}`)); }
    catch (error) { showError(error); }
    finally { setLoading(false); }
  }, [path, search, showError]);
  useEffect(() => { load(1, ''); }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  return { data, loading, search, setSearch, load };
}

function Toolbar({ search, setSearch, load, onCreate, canWrite }: {
  search: string; setSearch: (value: string) => void; load: (page?: number, term?: string) => void; onCreate?: () => void; canWrite: boolean;
}) {
  const { t } = useTranslation();
  return <div className="page-toolbar"><Space wrap><Input.Search allowClear placeholder={t('common.search')} value={search} onChange={(event) => setSearch(event.target.value)} onSearch={(value) => load(1, value)} style={{ width: 280 }} /></Space>{canWrite && onCreate && <Button type="primary" icon={<PlusOutlined />} onClick={onCreate}>{t('common.create')}</Button>}</div>;
}

function PageFooter<T>({ data, load }: { data: Page<T>; load: (page?: number) => void }) {
  const { t } = useTranslation();
  return <Pagination style={{ marginTop: 16 }} current={data.page} pageSize={data.page_size} total={data.total} onChange={load} showSizeChanger={false} showTotal={(total) => t('common.total', { count: total })} />;
}

const dataTypes = ['text', 'integer', 'decimal', 'boolean', 'date', 'select'] as const;

export function CategoryPage({ kind }: { kind: 'assembly' | 'component' }) {
  const { t } = useTranslation();
  const { can } = useAuth();
  const showError = useError();
  const { data, loading, search, setSearch, load } = useList<Category>(`/categories/${kind}`);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [form] = Form.useForm();
  const canWrite = can('admin', 'engineer');
  const title = t(`nav.${kind}Categories`);

  const openForm = (category?: Category) => {
    setEditing(category ?? null);
    form.setFieldsValue(category ?? { code: '', name: '', description: '', enabled: true, attributes: [] });
    setOpen(true);
  };
  const submit = async (values: unknown) => {
    try {
      if (editing) await patch(`/categories/${kind}/${editing.id}`, values);
      else await post(`/categories/${kind}`, values);
      setOpen(false); await load();
    } catch (error) { showError(error); }
  };

  return (
    <Card className="page-card" title={title}>
      <Alert message={t('pages.categoryHint')} type="info" showIcon style={{ marginBottom: 16 }} />
      <Toolbar search={search} setSearch={setSearch} load={load} onCreate={() => openForm()} canWrite={canWrite} />
      <Table rowKey="id" loading={loading} dataSource={data.items} pagination={false} scroll={{ x: 900 }} columns={[
        { title: t('common.code'), dataIndex: 'code' }, { title: t('common.name'), dataIndex: 'name' },
        { title: t('fields.attributes'), dataIndex: 'attributes', render: (items: unknown[]) => <Tag>{items.length}</Tag> },
        { title: t('common.status'), dataIndex: 'enabled', render: (value: boolean) => <StatusTag value={value ? 'active' : 'inactive'} /> },
        { title: t('common.description'), dataIndex: 'description', ellipsis: true },
        ...(canWrite ? [{ title: t('common.actions'), render: (_: unknown, item: Category) => <Space><Button type="link" onClick={() => openForm(item)}>{t('common.edit')}</Button><Popconfirm title={t('common.confirmDelete')} onConfirm={() => remove(`/categories/${kind}/${item.id}`).then(() => load()).catch(showError)}><Button type="link" danger>{t('common.delete')}</Button></Popconfirm></Space> }] : []),
      ]} />
      <PageFooter data={data} load={load} />
      <Modal title={`${editing ? t('common.edit') : t('common.create')} ${title}`} open={open} onCancel={() => setOpen(false)} onOk={() => form.submit()} width={1000} destroyOnHidden>
        <Form form={form} layout="vertical" onFinish={submit}>
          <Row gutter={16}><Col span={8}><Form.Item name="code" label={t('common.code')} rules={[{ required: true }]}><Input /></Form.Item></Col><Col span={8}><Form.Item name="name" label={t('common.name')} rules={[{ required: true }]}><Input /></Form.Item></Col><Col span={8}><Form.Item name="enabled" label={t('common.enabled')} valuePropName="checked"><Switch /></Form.Item></Col></Row>
          <Form.Item name="description" label={t('common.description')}><Input.TextArea rows={2} /></Form.Item>
          <Typography.Title level={5}>{t('fields.attributes')}</Typography.Title>
          <Form.List name="attributes">{(fields, { add, remove: removeField }) => <>
            {fields.map(({ key, name, ...rest }) => <Card size="small" key={key} style={{ marginBottom: 12 }} extra={<Button type="text" danger icon={<DeleteOutlined />} onClick={() => removeField(name)} />}>
              <Row gutter={12}>
                <Col span={5}><Form.Item {...rest} name={[name, 'code']} label={t('fields.attributeCode')} rules={[{ required: true }]}><Input /></Form.Item></Col>
                <Col span={5}><Form.Item {...rest} name={[name, 'name']} label={t('fields.attributeName')} rules={[{ required: true }]}><Input /></Form.Item></Col>
                <Col span={4}><Form.Item {...rest} name={[name, 'data_type']} label={t('fields.dataType')} rules={[{ required: true }]}><Select options={dataTypes.map((value) => ({ value, label: value }))} /></Form.Item></Col>
                <Col span={3}><Form.Item {...rest} name={[name, 'unit']} label={t('fields.unit')}><Input /></Form.Item></Col>
                <Col span={3}><Form.Item {...rest} name={[name, 'sort_order']} label={t('common.sequence')}><InputNumber min={0} style={{ width: '100%' }} /></Form.Item></Col>
                <Col span={4}><Form.Item {...rest} name={[name, 'required']} label={t('common.required')} valuePropName="checked"><Switch /></Form.Item></Col>
                <Col span={10}><Form.Item noStyle shouldUpdate={(prev, cur) => prev.attributes?.[name]?.data_type !== cur.attributes?.[name]?.data_type}>{({ getFieldValue }) => getFieldValue(['attributes', name, 'data_type']) === 'select' && <Form.Item {...rest} name={[name, 'options']} label={t('fields.options')} rules={[{ required: true }]}><Select mode="tags" tokenSeparators={[',']} open={false} /></Form.Item>}</Form.Item></Col>
                {kind === 'component' && <Col span={4}><Form.Item {...rest} name={[name, 'sensitive']} label={t('fields.sensitive')} valuePropName="checked"><Switch /></Form.Item></Col>}
              </Row>
            </Card>)}
            <Button block type="dashed" icon={<PlusOutlined />} onClick={() => add({ data_type: 'text', required: false, sensitive: false, sort_order: fields.length, options: [] })}>{t('fields.addAttribute')}</Button>
          </>}</Form.List>
        </Form>
      </Modal>
    </Card>
  );
}

export function SchemePage({ kind }: { kind: 'assembly' | 'component' }) {
  const { t } = useTranslation();
  const { can } = useAuth();
  const showError = useError();
  const { data, loading, search, setSearch, load } = useList<Scheme>(`/schemes/${kind}`);
  const [categories, setCategories] = useState<Category[]>([]);
  const [components, setComponents] = useState<Scheme[]>([]);
  const [lines, setLines] = useState<LineScheme[]>([]);
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<Scheme | null>(null);
  const [editing, setEditing] = useState<Scheme | null>(null);
  const [form] = Form.useForm();
  const categoryId = Form.useWatch('category_id', form);
  const canWrite = can('admin', 'engineer');
  const category = categories.find((item) => item.id === categoryId);
  const title = t(`nav.${kind}Schemes`);

  useEffect(() => {
    api<Page<Category>>(`/categories/${kind}?page_size=200`).then((result) => setCategories(result.items)).catch(showError);
    if (kind === 'assembly') {
      api<Page<Scheme>>('/schemes/component?page_size=200').then((result) => setComponents(result.items)).catch(showError);
      api<Page<LineScheme>>('/line-schemes?page_size=200').then((result) => setLines(result.items)).catch(showError);
    }
  }, [kind, showError]);

  const openForm = (scheme?: Scheme) => {
    setEditing(scheme ?? null);
    form.setFieldsValue(scheme ?? { code: '', version: 'V1', name: '', description: '', status: 'draft', attributes: {}, bom: [], line_scheme_ids: [] });
    setOpen(true);
  };
  const locked = editing?.status !== 'draft' && Boolean(editing);
  const submit = async (values: unknown) => {
    try {
      if (editing) await patch(`/schemes/${kind}/${editing.id}`, values); else await post(`/schemes/${kind}`, values);
      setOpen(false); await load();
    } catch (error) { showError(error); }
  };

  return (
    <Card className="page-card" title={title}>
      <Alert message={t('pages.schemeHint')} type="info" showIcon style={{ marginBottom: 16 }} />
      <Toolbar search={search} setSearch={setSearch} load={load} onCreate={() => openForm()} canWrite={canWrite} />
      <Table rowKey="id" loading={loading} dataSource={data.items} pagination={false} scroll={{ x: 1100 }} columns={[
        { title: t('common.code'), dataIndex: 'code' }, { title: t('common.version'), dataIndex: 'version' },
        { title: t('common.name'), dataIndex: 'name' }, { title: t('common.category'), dataIndex: 'category_name' },
        { title: t('common.status'), dataIndex: 'status', render: (value: string) => <StatusTag value={value} /> },
        { title: t('common.actions'), render: (_: unknown, item: Scheme) => <Space><Button type="link" onClick={() => setDetail(item)}>{t('common.detail')}</Button>{canWrite && <><Button type="link" onClick={() => openForm(item)}>{t('common.edit')}</Button><Popconfirm title={t('common.confirmDelete')} onConfirm={() => remove(`/schemes/${kind}/${item.id}`).then(() => load()).catch(showError)}><Button type="link" danger>{t('common.delete')}</Button></Popconfirm></>}</Space> },
      ]} />
      <PageFooter data={data} load={load} />
      <Drawer title={t('common.detail')} open={Boolean(detail)} onClose={() => setDetail(null)} width={720}>
        {detail && <><Descriptions bordered column={2} size="small" items={[
          { key: 'code', label: t('common.code'), children: detail.code }, { key: 'version', label: t('common.version'), children: detail.version },
          { key: 'name', label: t('common.name'), children: detail.name }, { key: 'category', label: t('common.category'), children: detail.category_name },
          { key: 'status', label: t('common.status'), children: <StatusTag value={detail.status} /> }, { key: 'description', label: t('common.description'), children: detail.description },
        ]} />
        <Typography.Title level={5} className="detail-section">{t('fields.attributes')}</Typography.Title>
        <Descriptions bordered column={1} size="small" items={Object.entries(detail.attributes ?? {}).map(([key, value]) => ({ key, label: key, children: String(value) }))} />
        {kind === 'assembly' && <><Typography.Title level={5} className="detail-section">{t('fields.bom')}</Typography.Title><Table rowKey={(item) => item.component_scheme_id} dataSource={detail.bom} pagination={false} columns={[{ title: t('common.code'), dataIndex: 'component_scheme_code' }, { title: t('common.name'), dataIndex: 'component_scheme_name' }, { title: t('common.quantity'), dataIndex: 'quantity' }]} /></>}
        </>}
      </Drawer>
      <Modal title={`${editing ? t('common.edit') : t('common.create')} ${title}`} open={open} onCancel={() => setOpen(false)} onOk={() => form.submit()} width={1100} destroyOnHidden>
        <Form form={form} layout="vertical" onFinish={submit}>
          <Row gutter={16}>
            <Col span={6}><Form.Item name="category_id" label={t('common.category')} rules={[{ required: true }]}><Select disabled={locked} showSearch optionFilterProp="label" options={categories.map((item) => ({ value: item.id, label: `${item.code} - ${item.name}` }))} /></Form.Item></Col>
            <Col span={5}><Form.Item name="code" label={t('common.code')} rules={[{ required: true }]}><Input /></Form.Item></Col>
            <Col span={3}><Form.Item name="version" label={t('common.version')} rules={[{ required: true }]}><Input /></Form.Item></Col>
            <Col span={6}><Form.Item name="name" label={t('common.name')} rules={[{ required: true }]}><Input /></Form.Item></Col>
            <Col span={4}><Form.Item name="status" label={t('common.status')}><Select options={['draft', 'published', 'archived'].map((value) => ({ value, label: t(`status.${value}`) }))} /></Form.Item></Col>
          </Row>
          <Form.Item name="description" label={t('common.description')}><Input.TextArea rows={2} /></Form.Item>
          <Typography.Title level={5}>{t('fields.attributes')}</Typography.Title>
          <Row gutter={16}>{category?.attributes.map((attribute) => <Col span={8} key={attribute.code}><Form.Item name={['attributes', attribute.code]} label={`${attribute.name}${attribute.unit ? ` (${attribute.unit})` : ''}`} rules={[{ required: attribute.required }]} valuePropName={attribute.data_type === 'boolean' ? 'checked' : 'value'}>
            {attribute.data_type === 'boolean' ? <Switch disabled={locked} /> : attribute.data_type === 'integer' || attribute.data_type === 'decimal' ? <InputNumber disabled={locked} style={{ width: '100%' }} /> : attribute.data_type === 'select' ? <Select disabled={locked} options={(attribute.options ?? []).map((value) => ({ value, label: value }))} /> : attribute.data_type === 'date' ? <Input disabled={locked} type="date" /> : <Input disabled={locked || (attribute.sensitive && String(form.getFieldValue(['attributes', attribute.code])) === '******')} />}
          </Form.Item></Col>)}</Row>
          {kind === 'assembly' && <>
            <Typography.Title level={5}>{t('fields.bom')}</Typography.Title>
            <Form.List name="bom">{(fields, { add, remove: removeField }) => <>{fields.map(({ key, name, ...rest }) => <Row gutter={12} key={key}><Col span={10}><Form.Item {...rest} name={[name, 'component_scheme_id']} rules={[{ required: true }]}><Select disabled={locked} showSearch optionFilterProp="label" placeholder={t('fields.componentScheme')} options={components.map((item) => ({ value: item.id, label: `${item.code} ${item.version} - ${item.name}` }))} /></Form.Item></Col><Col span={4}><Form.Item {...rest} name={[name, 'quantity']} rules={[{ required: true }]}><InputNumber disabled={locked} min={1} placeholder={t('common.quantity')} style={{ width: '100%' }} /></Form.Item></Col><Col span={8}><Form.Item {...rest} name={[name, 'remark']}><Input disabled={locked} placeholder={t('common.remark')} /></Form.Item></Col><Col span={2}>{!locked && <Button type="text" danger icon={<DeleteOutlined />} onClick={() => removeField(name)} />}</Col></Row>)}{!locked && <Button block type="dashed" icon={<PlusOutlined />} onClick={() => add({ quantity: 1 })}>{t('fields.addBom')}</Button>}</>}</Form.List>
            <Form.Item name="line_scheme_ids" label={t('fields.allowedLines')} rules={[{ required: true }]}><Select disabled={locked} mode="multiple" options={lines.map((item) => ({ value: item.id, label: `${item.code} ${item.version} - ${item.name}` }))} /></Form.Item>
          </>}
        </Form>
      </Modal>
    </Card>
  );
}

export function StationSchemePage() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const showError = useError();
  const { data, loading, search, setSearch, load } = useList<StationScheme>('/station-schemes');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<StationScheme | null>(null);
  const [form] = Form.useForm();
  const canWrite = can('admin', 'engineer');
  const openForm = (item?: StationScheme) => { setEditing(item ?? null); form.setFieldsValue(item ?? { enabled: true, require_bom: false }); setOpen(true); };
  return <Card className="page-card" title={t('nav.stationSchemes')}>
    <Toolbar search={search} setSearch={setSearch} load={load} onCreate={() => openForm()} canWrite={canWrite} />
    <Table rowKey="id" dataSource={data.items} loading={loading} pagination={false} columns={[
      { title: t('common.code'), dataIndex: 'code' }, { title: t('common.name'), dataIndex: 'name' },
      { title: t('fields.requireBom'), dataIndex: 'require_bom', render: (value: boolean) => value ? t('common.yes') : t('common.no') },
      { title: t('common.status'), dataIndex: 'enabled', render: (value: boolean) => <StatusTag value={value ? 'active' : 'inactive'} /> },
      { title: t('common.description'), dataIndex: 'description' },
      ...(canWrite ? [{ title: t('common.actions'), render: (_: unknown, item: StationScheme) => <Space><Button type="link" onClick={() => openForm(item)}>{t('common.edit')}</Button><Popconfirm title={t('common.confirmDelete')} onConfirm={() => remove(`/station-schemes/${item.id}`).then(() => load()).catch(showError)}><Button danger type="link">{t('common.delete')}</Button></Popconfirm></Space> }] : []),
    ]} />
    <PageFooter data={data} load={load} />
    <Modal title={t('nav.stationSchemes')} open={open} onCancel={() => setOpen(false)} onOk={() => form.submit()} destroyOnHidden><Form form={form} layout="vertical" onFinish={async (values) => { try { if (editing) await patch(`/station-schemes/${editing.id}`, values); else await post('/station-schemes', values); setOpen(false); await load(); } catch (error) { showError(error); } }}>
      <Form.Item name="code" label={t('common.code')} rules={[{ required: true }]}><Input /></Form.Item><Form.Item name="name" label={t('common.name')} rules={[{ required: true }]}><Input /></Form.Item><Form.Item name="description" label={t('common.description')}><Input.TextArea /></Form.Item><Form.Item name="require_bom" label={t('fields.requireBom')} valuePropName="checked"><Switch /></Form.Item><Form.Item name="enabled" label={t('common.enabled')} valuePropName="checked"><Switch /></Form.Item>
    </Form></Modal>
  </Card>;
}

export function LineSchemePage() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const showError = useError();
  const { data, loading, search, setSearch, load } = useList<LineScheme>('/line-schemes');
  const [stations, setStations] = useState<StationScheme[]>([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<LineScheme | null>(null);
  const [form] = Form.useForm();
  const canWrite = can('admin', 'engineer');
  useEffect(() => { api<Page<StationScheme>>('/station-schemes?page_size=200').then((result) => setStations(result.items)).catch(showError); }, [showError]);
  const openForm = (item?: LineScheme) => { setEditing(item ?? null); form.setFieldsValue(item ?? { version: 'V1', status: 'draft', route: [] }); setOpen(true); };
  const locked = editing?.status !== 'draft' && Boolean(editing);
  return <Card className="page-card" title={t('nav.lineSchemes')}>
    <Alert message={t('pages.lineSchemeHint')} type="info" showIcon style={{ marginBottom: 16 }} />
    <Toolbar search={search} setSearch={setSearch} load={load} onCreate={() => openForm()} canWrite={canWrite} />
    <Table rowKey="id" dataSource={data.items} loading={loading} pagination={false} columns={[
      { title: t('common.code'), dataIndex: 'code' }, { title: t('common.version'), dataIndex: 'version' }, { title: t('common.name'), dataIndex: 'name' },
      { title: t('fields.route'), dataIndex: 'route', render: (route: LineScheme['route']) => <Space wrap>{route.map((item) => <Tag key={item.station_scheme_id}>{item.sequence}. {item.station_scheme_name}</Tag>)}</Space> },
      { title: t('common.status'), dataIndex: 'status', render: (value: string) => <StatusTag value={value} /> },
      ...(canWrite ? [{ title: t('common.actions'), render: (_: unknown, item: LineScheme) => <Space><Button type="link" onClick={() => openForm(item)}>{t('common.edit')}</Button><Popconfirm title={t('common.confirmDelete')} onConfirm={() => remove(`/line-schemes/${item.id}`).then(() => load()).catch(showError)}><Button danger type="link">{t('common.delete')}</Button></Popconfirm></Space> }] : []),
    ]} />
    <PageFooter data={data} load={load} />
    <Modal title={t('nav.lineSchemes')} width={850} open={open} onCancel={() => setOpen(false)} onOk={() => form.submit()} destroyOnHidden><Form form={form} layout="vertical" onFinish={async (values) => { try { if (editing) await patch(`/line-schemes/${editing.id}`, values); else await post('/line-schemes', values); setOpen(false); await load(); } catch (error) { showError(error); } }}>
      <Row gutter={16}><Col span={6}><Form.Item name="code" label={t('common.code')} rules={[{ required: true }]}><Input /></Form.Item></Col><Col span={4}><Form.Item name="version" label={t('common.version')} rules={[{ required: true }]}><Input /></Form.Item></Col><Col span={8}><Form.Item name="name" label={t('common.name')} rules={[{ required: true }]}><Input /></Form.Item></Col><Col span={6}><Form.Item name="status" label={t('common.status')}><Select options={['draft', 'published', 'archived'].map((value) => ({ value, label: t(`status.${value}`) }))} /></Form.Item></Col></Row>
      <Form.Item name="description" label={t('common.description')}><Input.TextArea /></Form.Item>
      <Typography.Title level={5}>{t('fields.route')}</Typography.Title>
      <Form.List name="route">{(fields, { add, remove: removeField, move }) => <>{fields.map(({ key, name, ...rest }, index) => <Row gutter={12} key={key}><Col flex="40px">{index + 1}</Col><Col flex="auto"><Form.Item {...rest} name={[name, 'station_scheme_id']} rules={[{ required: true }]}><Select disabled={locked} showSearch optionFilterProp="label" options={stations.map((item) => ({ value: item.id, label: `${item.code} - ${item.name}` }))} /></Form.Item></Col>{!locked && <Col><Space><Button icon={<ArrowUpOutlined />} disabled={index === 0} onClick={() => move(index, index - 1)} /><Button icon={<ArrowDownOutlined />} disabled={index === fields.length - 1} onClick={() => move(index, index + 1)} /><Button danger icon={<DeleteOutlined />} onClick={() => removeField(name)} /></Space></Col>}</Row>)}{!locked && <Button block type="dashed" icon={<PlusOutlined />} onClick={() => add({})}>{t('fields.addStation')}</Button>}</>}</Form.List>
    </Form></Modal>
  </Card>;
}

export function LineInstancePage() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const showError = useError();
  const { data, loading, search, setSearch, load } = useList<LineInstance>('/line-instances');
  const [schemes, setSchemes] = useState<LineScheme[]>([]);
  const [stationSchemes, setStationSchemes] = useState<StationScheme[]>([]);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<LineInstance | null>(null);
  const [stations, setStations] = useState<StationInstance[]>([]);
  const [form] = Form.useForm();
  const canWrite = can('admin', 'engineer');
  useEffect(() => {
    api<Page<LineScheme>>('/line-schemes?page_size=200&status=published').then((result) => setSchemes(result.items)).catch(showError);
    api<Page<StationScheme>>('/station-schemes?page_size=200').then((result) => setStationSchemes(result.items)).catch(showError);
  }, [showError]);
  const openStations = (item: LineInstance) => { setSelected(item); setStations(item.stations ?? []); };
  const move = (index: number, target: number) => { const next = [...stations]; [next[index], next[target]] = [next[target], next[index]]; setStations(next); };
  const update = (index: number, values: Partial<StationInstance>) => setStations((current) => current.map((item, position) => position === index ? { ...item, ...values } : item));
  return <Card className="page-card" title={t('nav.lineInstances')}>
    <Alert message={t('pages.lineInstanceHint')} type="info" showIcon style={{ marginBottom: 16 }} />
    <Toolbar search={search} setSearch={setSearch} load={load} onCreate={() => { form.resetFields(); setOpen(true); }} canWrite={canWrite} />
    <Table rowKey="id" dataSource={data.items} loading={loading} pagination={false} columns={[
      { title: t('common.code'), dataIndex: 'code' }, { title: t('common.name'), dataIndex: 'name' }, { title: t('fields.lineScheme'), dataIndex: 'line_scheme_name' },
      { title: t('common.status'), dataIndex: 'status', render: (value: string) => <StatusTag value={value} /> },
      { title: t('common.actions'), render: (_: unknown, item: LineInstance) => <Space><Button type="link" onClick={() => openStations(item)}>{t('fields.route')}</Button>{canWrite && <Popconfirm title={t('common.confirmDelete')} onConfirm={() => remove(`/line-instances/${item.id}`).then(() => load()).catch(showError)}><Button danger type="link">{t('common.delete')}</Button></Popconfirm>}</Space> },
    ]} />
    <PageFooter data={data} load={load} />
    <Modal title={t('common.create')} open={open} onCancel={() => setOpen(false)} onOk={() => form.submit()} destroyOnHidden><Form form={form} layout="vertical" onFinish={async (values) => { try { await post('/line-instances', values); setOpen(false); await load(); } catch (error) { showError(error); } }}>
      <Form.Item name="line_scheme_id" label={t('fields.lineScheme')} rules={[{ required: true }]}><Select options={schemes.map((item) => ({ value: item.id, label: `${item.code} ${item.version} - ${item.name}` }))} /></Form.Item><Form.Item name="code" label={t('common.code')} rules={[{ required: true }]}><Input /></Form.Item><Form.Item name="name" label={t('common.name')} rules={[{ required: true }]}><Input /></Form.Item>
    </Form></Modal>
    <Drawer title={`${selected?.name ?? ''} - ${t('fields.route')}`} width={1000} open={Boolean(selected)} onClose={() => setSelected(null)} extra={canWrite && <Button type="primary" onClick={async () => { try { const result = await put<LineInstance>(`/line-instances/${selected!.id}/stations`, { stations }); setSelected(result); setStations(result.stations ?? []); await load(); } catch (error) { showError(error); } }}>{t('common.save')}</Button>}>
      <Table rowKey={(item) => item.id || `new-${item.code}`} dataSource={stations} pagination={false} columns={[
        { title: t('common.sequence'), render: (_: unknown, __: StationInstance, index: number) => index + 1 },
        { title: t('fields.stationScheme'), dataIndex: 'station_scheme_id', render: (value: number, item: StationInstance) => item.id ? `${item.station_scheme_code} - ${item.station_scheme_name}` : <Select value={value} style={{ width: '100%' }} onChange={(station_scheme_id) => update(stations.indexOf(item), { station_scheme_id })} options={stationSchemes.map((scheme) => ({ value: scheme.id, label: `${scheme.code} - ${scheme.name}` }))} /> },
        { title: t('common.code'), dataIndex: 'code', render: (value: string, __: StationInstance, index: number) => <Input value={value} disabled={!canWrite} onChange={(event) => update(index, { code: event.target.value })} /> },
        { title: t('common.name'), dataIndex: 'name', render: (value: string, __: StationInstance, index: number) => <Input value={value} disabled={!canWrite} onChange={(event) => update(index, { name: event.target.value })} /> },
        { title: t('common.enabled'), dataIndex: 'enabled', render: (value: boolean, __: StationInstance, index: number) => <Switch checked={value} disabled={!canWrite} onChange={(enabled) => update(index, { enabled })} /> },
        ...(canWrite ? [{ title: t('common.actions'), render: (_: unknown, __: StationInstance, index: number) => <Space><Button icon={<ArrowUpOutlined />} disabled={index === 0} onClick={() => move(index, index - 1)} /><Button icon={<ArrowDownOutlined />} disabled={index === stations.length - 1} onClick={() => move(index, index + 1)} /><Button danger icon={<DeleteOutlined />} onClick={() => setStations((current) => current.filter((_, position) => position !== index))} /></Space> }] : []),
      ]} />
      {canWrite && <Button style={{ marginTop: 16 }} block type="dashed" icon={<PlusOutlined />} onClick={() => setStations((current) => [...current, { id: 0, line_instance_id: selected!.id, station_scheme_id: stationSchemes[0]?.id, station_scheme_code: '', station_scheme_name: '', require_bom: false, code: `${selected!.code}-NEW-${current.length + 1}`, name: '', sequence: current.length + 1, enabled: true }])}>{t('fields.addStation')}</Button>}
    </Drawer>
  </Card>;
}

export function StationInstancePage() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const showError = useError();
  const { data, loading, search, setSearch, load } = useList<StationInstance>('/station-instances');
  const [editing, setEditing] = useState<StationInstance | null>(null);
  const [form] = Form.useForm();
  const canWrite = can('admin', 'engineer');
  return <Card className="page-card" title={t('nav.stationInstances')}>
    <Toolbar search={search} setSearch={setSearch} load={load} canWrite={false} />
    <Table rowKey="id" dataSource={data.items} loading={loading} pagination={false} columns={[
      { title: t('common.code'), dataIndex: 'code' }, { title: t('common.name'), dataIndex: 'name' },
      { title: t('fields.stationScheme'), dataIndex: 'station_scheme_name' }, { title: t('fields.lineInstance'), dataIndex: 'line_instance_id' },
      { title: t('common.sequence'), dataIndex: 'sequence' }, { title: t('common.enabled'), dataIndex: 'enabled', render: (value: boolean) => <StatusTag value={value ? 'active' : 'inactive'} /> },
      ...(canWrite ? [{ title: t('common.actions'), render: (_: unknown, item: StationInstance) => <Button type="link" onClick={() => { setEditing(item); form.setFieldsValue(item); }}>{t('common.edit')}</Button> }] : []),
    ]} />
    <PageFooter data={data} load={load} />
    <Modal title={t('common.edit')} open={Boolean(editing)} onCancel={() => setEditing(null)} onOk={() => form.submit()} destroyOnHidden><Form form={form} layout="vertical" onFinish={async (values) => { try { await patch(`/station-instances/${editing!.id}`, values); setEditing(null); await load(); } catch (error) { showError(error); } }}><Form.Item name="code" label={t('common.code')} rules={[{ required: true }]}><Input /></Form.Item><Form.Item name="name" label={t('common.name')} rules={[{ required: true }]}><Input /></Form.Item><Form.Item name="enabled" label={t('common.enabled')} valuePropName="checked"><Switch /></Form.Item></Form></Modal>
  </Card>;
}
