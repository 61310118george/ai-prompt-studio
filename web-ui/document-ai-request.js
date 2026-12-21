// Pure request construction shared by the builder and AI controller.
export function sharedContextText(intake, common = {}) {
  return intake
    .map(field => [field.label, common[field.id]?.trim()])
    .filter(([, answer]) => answer)
    .map(([label, answer]) => `${label}：${answer}`)
    .join('\n');
}

export function questionRequest(source) {
  return {
    schema_version: source.schema_version,
    major: source.major,
    minor: source.minor,
    title: source.title,
    tags: source.tags,
    document_types: [...source.document_types],
    guidance: source.guidance,
    common: structuredClone(source.common || {}),
    additional_context: source.additional_context || '',
    consent: true,
  };
}

export function clarificationRequest(source, mode, fieldId) {
  return {
    mode,
    field_id: fieldId,
    schema_version: source.schema_version,
    ai_schema: source.ai_schema || null,
    major: source.major,
    minor: source.minor,
    title: source.title,
    tags: source.tags,
    document_type: source.document_type,
    guidance: source.guidance,
    project_context: source.project_context || '',
    content: mode === 'revise' ? source.fields[fieldId] || '' : '',
    consent: true,
  };
}
