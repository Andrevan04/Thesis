DO $$
DECLARE
  item RECORD;
  sequence_name TEXT;
  max_id BIGINT;
  last_id BIGINT;
  sequence_called BOOLEAN;
BEGIN
  FOR item IN
    SELECT * FROM (VALUES
      ('users', 'user_id'),
      ('incident', 'incident_id'),
      ('rescue_unit', 'unit_id'),
      ('road_node', 'node_id'),
      ('road_edge', 'edge_id'),
      ('dispatch', 'dispatch_id'),
      ('route', 'route_id'),
      ('system_log', 'log_id')
    ) AS primary_keys(table_name, column_name)
  LOOP
    sequence_name := item.table_name || '_' || item.column_name || '_seq';

    EXECUTE format('CREATE SEQUENCE IF NOT EXISTS public.%I', sequence_name);
    EXECUTE format(
      'ALTER TABLE public.%I ALTER COLUMN %I SET DEFAULT nextval(%L::regclass)',
      item.table_name,
      item.column_name,
      'public.' || sequence_name
    );
    EXECUTE format(
      'ALTER SEQUENCE public.%I OWNED BY public.%I.%I',
      sequence_name,
      item.table_name,
      item.column_name
    );
    EXECUTE format(
      'SELECT COALESCE(MAX(%I), 0) FROM public.%I',
      item.column_name,
      item.table_name
    ) INTO max_id;
    EXECUTE format(
      'SELECT last_value, is_called FROM public.%I',
      sequence_name
    ) INTO last_id, sequence_called;

    IF max_id = 0 AND NOT sequence_called THEN
      PERFORM setval(('public.' || sequence_name)::regclass, 1, FALSE);
    ELSE
      PERFORM setval(
        ('public.' || sequence_name)::regclass,
        GREATEST(max_id, CASE WHEN sequence_called THEN last_id ELSE 0 END),
        TRUE
      );
    END IF;
  END LOOP;
END $$;
