# Data Pipelines

## Evaluation Processing

```mermaid
graph TD
    Request([API request or quarterly cron]) -->|website jobs| Dispatch[(Page dispatch queues)]
    Request -->|page jobs| Eval[(Evaluation queues: public, private, quarterly)]
    Dispatch -->|Page extractors| Eval
    Upload([AMS user uploads an exported report]) --> Outbox[(Outbox in PostgreSQL)]
    Outbox -->|Relayer, every 5s| UploadQ[(Upload queue)]

    Eval --> Worker[Evaluation workers]
    UploadQ --> UploadW[Upload worker]
    Worker --> S3[(S3: report files)]
    UploadW --> S3
    Worker --> PG[(PostgreSQL: evaluation and page status)]
    UploadW --> PG
    Worker -->|one stream for AMS, one for Monitor| Stream[(Redis Streams)]
    UploadW --> Stream

    Eval -->|3 attempts failed| DLQ[(Dead letter queues)]
    UploadQ -->|attempts failed| DLQ
```

## Evaluation Data Ingestion

```mermaid
graph TD
    Stream[(Redis Stream)] -->|Batches| Consumer[EvaluationConsumer in monitor-server]
    Consumer -->|XACK and XDEL| Stream
    Consumer -->|Rows that keep failing| Dead[(Dead stream)]
    Consumer --> Temp

    subgraph CH [ClickHouse]
        Temp[evaluations_temp: current quarter]
        Final[evaluations: closed quarters]
        Temp -->|refresh every 90 s| LatestTemp[latest_page_evaluations_temp]
        Final -->|materialized view| Latest[latest_page_evaluations]
        LatestTemp --> Views[Latest evaluation per page views]
        Latest --> Views
        Views -->|refresh every 2 to 5 min| Stats[Global, rules and directory statistics]
    end

    Closure([Quarterly closure]) -->|Copy the latest of each page| Final
    Views --> API[Analytics API]
    Stats --> API
```

The Monitor follows the same path with its own stream and consumer, writing to the same tables. Each row carries a `context` column (`ams` or `monitor`) that the consumer stamps, and every table is ordered by it first; the AMS and the Monitor views filter on it, so a page that is in both contexts has one latest evaluation in each.
Each row also carries `ruleset_version`, the version of `@a12e/accessmonitor-rulesets` that calculated the metrics. It is stored in `evaluations` and `evaluations_temp` only, and rows published without it are stored with an empty value.

## Monitor cleanup

The Monitor shows only the latest evaluation of each page, but it can receive many more evaluations than the AMS.
To keep a single evaluation per page and per period, and to keep the points of a future time series, a cleanup runs on a schedule:

- In each period (`month` or `quarter`) the latest evaluation of each page is kept; the others are removed from PostgreSQL, S3 and ClickHouse.
- The latest evaluation of a period that has ended is frozen and becomes a point of the history (`evaluations`, context `monitor`). The one of the current period stays unfrozen, since a newer one may replace it.
- An evaluation that also belongs to another context (only the ones migrated from v1) is not touched: the other context decides about it.
- The result does not depend on the day the cleanup runs, so the schedule is a setting.

| Variable                  | Default        | Meaning                                                            |
| ------------------------- | -------------- | ------------------------------------------------------------------ |
| `MONITOR_CLEANUP_ENABLED` | `false`        | Schedules the cleanup                                              |
| `MONITOR_CLEANUP_CRON`    | `0 3 1,15 * *` | Cron expression, Europe/Lisbon time: 03:00 on the 1st and the 15th |
| `MONITOR_CLEANUP_PERIOD`  | `month`        | `month` or `quarter`                                               |

The AMS keeps its own quarterly closure (`QUARTERLY_CLOSURE_ENABLED`).

`MonitorCleanupTask` schedules it when `MONITOR_CLEANUP_ENABLED` is true, and runs `MonitorCleanupService` directly. A PostgreSQL advisory lock allows one run at a time across all instances: the final ClickHouse table does not remove duplicates, so two runs at once could copy the same evaluation twice. A run that finds the lock taken does nothing, and a failed run is repeated by the next tick.
Removing an evaluation by hand also clears the tables of the user's context, frozen or not.
