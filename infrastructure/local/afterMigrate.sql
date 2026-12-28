GRANT USAGE ON SCHEMA ${app_schema} TO ${runtime_role};
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${app_schema} TO ${runtime_role};
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ${app_schema} TO ${runtime_role};
REVOKE ALL ON TABLE ${app_schema}.flyway_schema_history FROM ${runtime_role};
