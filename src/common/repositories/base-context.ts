export interface TableMetadataDescriptor {
  readonly table: string;
  readonly alias: string;
  readonly pk: string;
  readonly fk: string;
}

export interface ContextRuleTablesMap {
  readonly mainTable: TableMetadataDescriptor;
  readonly contextTable: TableMetadataDescriptor;
  readonly helperTable?: TableMetadataDescriptor;
  readonly hasHelperTable: boolean;
}

// Configuração mínima exigida às classes filhas / factories
export interface RepositoryTableConfig {
  readonly mainTable: TableMetadataDescriptor;
  readonly contextTable: TableMetadataDescriptor;
  readonly hasHelperTable: boolean;

  readonly helperTable?: TableMetadataDescriptor;
}

export const BASE_CONTEXT_CONFIG_TOKEN = Symbol('CONFIG_TOKEN');
