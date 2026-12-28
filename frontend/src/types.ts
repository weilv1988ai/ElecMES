export type Role = 'admin' | 'engineer' | 'operator' | 'repair' | 'viewer';

export interface User {
  id: number;
  username: string;
  display_name: string;
  role: Role;
  active: boolean;
  created_at?: string;
}

export interface AttributeDefinition {
  id?: number;
  category_id?: number;
  code: string;
  name: string;
  data_type: 'text' | 'integer' | 'decimal' | 'boolean' | 'date' | 'select';
  unit?: string;
  required: boolean;
  sensitive: boolean;
  sort_order: number;
  options: string[];
}

export interface Category {
  id: number;
  kind: string;
  code: string;
  name: string;
  description: string;
  enabled: boolean;
  attributes: AttributeDefinition[];
}

export interface BomItem {
  id?: number;
  component_scheme_id: number;
  component_scheme_code?: string;
  component_scheme_name?: string;
  quantity: number;
  remark?: string;
}

export interface Scheme {
  id: number;
  kind: string;
  category_id: number;
  category_name: string;
  code: string;
  version: string;
  name: string;
  description: string;
  status: string;
  attributes: Record<string, unknown>;
  bom?: BomItem[];
  line_scheme_ids?: number[];
}

export interface StationScheme {
  id: number;
  code: string;
  name: string;
  description: string;
  require_bom: boolean;
  enabled: boolean;
}

export interface RouteItem {
  id?: number;
  station_scheme_id: number;
  station_scheme_code?: string;
  station_scheme_name?: string;
  require_bom?: boolean;
  sequence?: number;
}

export interface LineScheme {
  id: number;
  code: string;
  version: string;
  name: string;
  description: string;
  status: string;
  route: RouteItem[];
}

export interface StationInstance {
  id: number;
  line_instance_id: number;
  station_scheme_id: number;
  station_scheme_code: string;
  station_scheme_name: string;
  require_bom: boolean;
  code: string;
  name: string;
  sequence: number;
  enabled: boolean;
}

export interface LineInstance {
  id: number;
  line_scheme_id: number;
  line_scheme_code: string;
  line_scheme_name: string;
  code: string;
  name: string;
  status: string;
  stations?: StationInstance[];
}

export interface WorkOrder {
  id: number;
  code: string;
  assembly_scheme_id: number;
  assembly_scheme_code: string;
  assembly_scheme_name: string;
  line_instance_id: number;
  line_instance_code: string;
  planned_quantity: number;
  planned_date: string;
  status: string;
  produced_quantity: number;
  route?: RouteSnapshot[];
  bom?: BomSnapshot[];
  assemblies?: AssemblyInstance[];
}

export interface RouteSnapshot {
  station_instance_id: number;
  station_scheme_id: number;
  station_code: string;
  station_name: string;
  sequence: number;
  require_bom: boolean;
}

export interface BomSnapshot {
  component_scheme_id: number;
  component_scheme_code: string;
  component_scheme_name: string;
  quantity: number;
}

export interface Binding {
  id: number;
  assembly_sn: string;
  component_sn: string;
  component_scheme_id: number;
  component_scheme_code: string;
  station_instance_id: number;
  station_name: string;
  bound_at: string;
  unbound_at?: string;
  active: boolean;
}

export interface StationRecord {
  id: number;
  assembly_sn: string;
  station_name: string;
  sequence: number;
  result: 'pass' | 'fail';
  remark: string;
  operator: string;
  created_at: string;
  payload: string;
  signature: string;
  key_serial: string;
}

export interface AssemblyInstance {
  id: number;
  sn: string;
  assembly_scheme_code: string;
  work_order_id: number;
  work_order_code: string;
  line_instance_id: number;
  current_sequence: number;
  status: string;
  completed_at?: string;
  bindings?: Binding[];
  station_records?: StationRecord[];
  defects?: Defect[];
  completion?: CompletionRecord;
}

export interface ComponentInstance {
  id: number;
  sn: string;
  component_scheme_id: number;
  component_scheme_code: string;
  component_scheme_name: string;
  status: string;
  bindings?: Binding[];
}

export interface Defect {
  id: number;
  assembly_sn: string;
  station_name: string;
  defect_type: string;
  phenomenon: string;
  status: string;
  created_at: string;
  repairs?: Repair[];
}

export interface Repair {
  id: number;
  reason: string;
  action: string;
  operator: string;
  created_at: string;
}

export interface CompletionRecord {
  id: number;
  assembly_sn: string;
  completed_at: string;
  payload: string;
  signature: string;
  key_serial: string;
}

export interface KmsKey {
  id: number;
  serial: string;
  name: string;
  purpose: 'encryption' | 'signing';
  algorithm: string;
  enabled: boolean;
  public_key?: string;
}
