import { sql } from "@forge/sql";

let schemaInitialized = false;

/**
 * Idempotently initializes all Forge SQL tables required by BrandProof.
 * Safe to call on every cold start and on app install.
 */
export async function ensureSchema() {
  if (schemaInitialized) return;

  const statements = [
    `CREATE TABLE IF NOT EXISTS creative_versions (
      id VARCHAR(64) PRIMARY KEY,
      issue_key VARCHAR(32) NOT NULL,
      project_key VARCHAR(32) NOT NULL,
      version_num INT NOT NULL,
      title VARCHAR(255) NOT NULL,
      channel VARCHAR(64) NOT NULL,
      attachment_id VARCHAR(64),
      filename VARCHAR(255),
      ad_copy TEXT,
      image_data_url MEDIUMTEXT,
      audit_json TEXT NOT NULL,
      created_at VARCHAR(64) NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS image_pins (
      id VARCHAR(64) PRIMARY KEY,
      issue_key VARCHAR(32) NOT NULL,
      version_num INT NOT NULL,
      x_percent DOUBLE NOT NULL,
      y_percent DOUBLE NOT NULL,
      author VARCHAR(128) NOT NULL,
      comment TEXT NOT NULL,
      resolved TINYINT(1) NOT NULL DEFAULT 0,
      created_at VARCHAR(64) NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS approval_gates (
      issue_key VARCHAR(32) PRIMARY KEY,
      version_num INT NOT NULL DEFAULT 1,
      brand_approved TINYINT(1) NOT NULL DEFAULT 0,
      brand_approved_by VARCHAR(128),
      legal_approved TINYINT(1) NOT NULL DEFAULT 0,
      legal_approved_by VARCHAR(128),
      updated_at VARCHAR(64) NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS impact_rulebook_snapshot (
      id INT PRIMARY KEY,
      current_json TEXT NOT NULL,
      previous_json TEXT,
      changed_at VARCHAR(64) NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS impact_remediation_tasks (
      id VARCHAR(64) PRIMARY KEY,
      issue_key VARCHAR(32) NOT NULL,
      task_key VARCHAR(32) NOT NULL,
      created_at VARCHAR(64) NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS audit_history (
      id VARCHAR(64) PRIMARY KEY,
      issue_key VARCHAR(32) NOT NULL,
      actor VARCHAR(128) NOT NULL,
      action VARCHAR(64) NOT NULL,
      details TEXT,
      created_at VARCHAR(64) NOT NULL
    )`
  ];

  for (const stmt of statements) {
    await sql.executeDDL(stmt);
  }

  schemaInitialized = true;
}
