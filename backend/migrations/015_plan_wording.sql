-- 015 · Premium listed a multi-campus dashboard that does not exist yet.
update plans set features = array_remove(features, 'Multi-campus dashboard'), updated_at = now()
  where 'Multi-campus dashboard' = any(features);
