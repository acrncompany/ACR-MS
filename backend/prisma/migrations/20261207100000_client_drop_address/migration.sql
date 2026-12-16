-- The single free-text address is replaced by the structured address fields (city, district,
-- PIN, state, country, landmark).
ALTER TABLE "clients" DROP COLUMN "address";
