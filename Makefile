sync_backend_schema:
	cd mao && oapi-codegen -config oapi-codegen.yaml ../contracts/openapi.yaml

sync_frontend_schema:
	cd mao-ui && vp run codegen

schema_sync: sync_backend_schema sync_frontend_schema

.PHONY= sync_backend_schema sync_frontend_schema