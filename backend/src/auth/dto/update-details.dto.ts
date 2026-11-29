import { IsIn, Matches } from 'class-validator';
import { CONTACT_NUMBER, DEPARTMENTS } from '../../users/departments';

/** A reporter's own details: their department and contact number. */
export class UpdateDetailsDto {
  @IsIn(DEPARTMENTS, { message: 'Choose your department from the list' })
  department!: string;

  @Matches(CONTACT_NUMBER, { message: 'Contact number must start with 09 and have 11 digits' })
  contactNumber!: string;
}
