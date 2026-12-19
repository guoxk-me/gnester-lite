// AI modified: services share pagination types without depending on HTTP pipes or Swagger.
export interface Pagination {
  readonly page: number;
  readonly pageSize: number;
}

export interface Page<RecordType> {
  readonly records: readonly RecordType[];
  readonly total: number;
}
