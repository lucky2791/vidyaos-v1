-- 029 · The school's colour is available on every plan, so Premium no longer lists it.
update plans set features = array_remove(features, 'School colours on apps and receipts') where key = 'premium';
