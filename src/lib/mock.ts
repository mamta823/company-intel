import type { CompanyFields } from "@/lib/types";

/** Sample data used when USE_MOCK_DATA=true, so the UI can be tested without spending API credits. */
export const MOCK_WEBSITE: CompanyFields = {
  company_name: "ABCD Technologies Pvt Ltd",
  ceo: "Jane Smith",
  cto: "Alex Kumar",
  founder: "Jane Smith, Ravi Patel",
  founded: "2012",
  company_working: "IT consulting and software development",
  address: "Pune, Maharashtra, India",
  email: "info@example.com",
  phone: "+91 20 0000 0000",
};

export const MOCK_EXTERNAL: CompanyFields = {
  company_name: "ABCD Technologies",
  ceo: "Jane Smith",
  cto: "Alex K.",
  founder: "Jane Smith",
  founded: "Founded in 2012",
  company_working: "Information technology & services: IT consulting and software development",
  address: "Pune, India",
  email: null,
  phone: "020 0000 0000",
};
