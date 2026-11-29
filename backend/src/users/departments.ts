// Departments and offices a reporter can belong to (CvSU Imus). Reporters pick
// one when they first sign in; it fills in their Job Order Forms.

export const DEPARTMENTS = [
  // academic departments
  'Department of Biological and Physical Sciences',
  'Department of Computer Studies (DCS)',
  'Department of Hospitality Management',
  'Department of Language and Mass Communication',
  'Department of Management',
  'Department of Management Entrepreneurship Cluster',
  'Department of Management Office Administration Cluster',
  'Department of Physical Education',
  'Department of Social Sciences and Humanities',
  'Department of Teacher Education',
  // offices
  'Admission Office',
  'Civil Security Unit and DRRM Office',
  'Discipline Office and Campus Inspector Office',
  'Gender and Development and Knowledge Management Center Office',
  'Institutional Development Office',
  'Office of Student Affairs and Services (OSAS)',
  'Office of the Accounting Unit',
  'Office of the Campus Administrator',
  'Office of the Campus Registrar',
  'Research Development and Extension Office',
  'Resource Generation Office',
  'ROTC Office',
  'Other',
];

/** Philippine mobile number: 09 followed by 9 digits (11 in all). */
export const CONTACT_NUMBER = /^09\d{9}$/;
