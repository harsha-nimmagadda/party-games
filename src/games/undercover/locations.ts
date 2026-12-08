/**
 * Undercover content: original, family-safe locations with roles. Shared by every client (views only carry
 * indices), so changing this list changes the protocol: only append, never reorder.
 */
export interface Location {
  name: string;
  emoji: string;
  roles: string[];
}

export const LOCATIONS: readonly Location[] = [
  { name: 'Ski Lodge', emoji: '🎿', roles: ['Ski instructor', 'Snowboarder', 'Hot cocoa seller', 'Lift operator', 'Injured skier', 'Fireplace dozer'] },
  { name: 'Submarine', emoji: '🌊', roles: ['Captain', 'Sonar operator', 'Cook', 'Engineer', 'Nervous recruit', 'Navigator'] },
  { name: 'Circus Tent', emoji: '🎪', roles: ['Ringmaster', 'Acrobat', 'Juggler', 'Clown', 'Popcorn seller', 'Kid in the front row'] },
  { name: 'Space Station', emoji: '🛰️', roles: ['Commander', 'Botanist', 'Space tourist', 'Robot technician', 'Doctor', 'Mission controller on video'] },
  { name: 'Pirate Ship', emoji: '🏴\u200d☠️', roles: ['Captain', 'First mate', 'Lookout', 'Parrot keeper', 'Cook', 'Stowaway'] },
  { name: 'Hospital', emoji: '🏥', roles: ['Surgeon', 'Nurse', 'Patient', 'Visitor with flowers', 'Receptionist', 'Cafeteria cook'] },
  { name: 'Movie Set', emoji: '🎬', roles: ['Director', 'Lead actor', 'Stunt performer', 'Makeup artist', 'Camera operator', 'Extra'] },
  { name: 'Bakery', emoji: '🥐', roles: ['Head baker', 'Cake decorator', 'Delivery rider', 'Hungry customer', 'Cashier', 'Apprentice'] },
  { name: 'Zoo', emoji: '🦒', roles: ['Zookeeper', 'Vet', 'Tour guide', 'School kid', 'Photographer', 'Ice cream seller'] },
  { name: 'Airport', emoji: '✈️', roles: ['Pilot', 'Flight attendant', 'Security officer', 'Late passenger', 'Baggage handler', 'Duty free clerk'] },
  { name: 'Haunted Mansion', emoji: '👻', roles: ['Ghost hunter', 'Butler', 'Brave kid', 'Tour guide', 'Old caretaker', 'Scared visitor'] },
  { name: 'Beach Resort', emoji: '🏖️', roles: ['Lifeguard', 'Surf teacher', 'Sunbather', 'Bartender', 'Sandcastle builder', 'Hotel manager'] },
  { name: 'Train Station', emoji: '🚉', roles: ['Conductor', 'Ticket seller', 'Commuter', 'Busker', 'Lost tourist', 'Cleaner'] },
  { name: 'Museum', emoji: '🏛️', roles: ['Curator', 'Security guard', 'Art student', 'Tour guide', 'Gift shop clerk', 'Sleepy visitor'] },
  { name: 'Rock Concert', emoji: '🎸', roles: ['Lead singer', 'Drummer', 'Sound engineer', 'Superfan', 'Security', 'Merch seller'] },
  { name: 'Farm', emoji: '🚜', roles: ['Farmer', 'Sheepdog trainer', 'Tractor driver', 'Visiting kid', 'Vet', 'Market seller'] },
  { name: 'School', emoji: '🏫', roles: ['Teacher', 'Principal', 'Student', 'Janitor', 'Lunch server', 'Substitute teacher'] },
  { name: 'Police Station', emoji: '🚓', roles: ['Detective', 'Desk sergeant', 'Witness', 'Lawyer', 'Rookie officer', 'Lost dog owner'] },
  { name: 'Wedding', emoji: '💒', roles: ['Bride', 'Groom', 'Best friend', 'Photographer', 'Wedding planner', 'Dancing uncle'] },
  { name: 'Library', emoji: '📚', roles: ['Librarian', 'Student cramming', 'Author on a tour', 'Story time reader', 'Book club member', 'Quiet napper'] },
  { name: 'Cruise Ship', emoji: '🛳️', roles: ['Captain', 'Entertainer', 'Chef', 'Seasick passenger', 'Pool attendant', 'Honeymooner'] },
  { name: 'Casino Night', emoji: '🎲', roles: ['Card dealer', 'High roller', 'Security', 'Magician', 'Waiter', 'Lucky first timer'] },
  { name: 'Jungle Camp', emoji: '🌴', roles: ['Explorer', 'Guide', 'Botanist', 'Photographer', 'Camp cook', 'Lost hiker'] },
  { name: 'Theme Park', emoji: '🎢', roles: ['Ride operator', 'Mascot', 'Thrill seeker', 'Tired parent', 'Candy floss seller', 'Photo booth clerk'] },
  { name: 'Restaurant Kitchen', emoji: '🍳', roles: ['Head chef', 'Dishwasher', 'Food critic', 'Waiter', 'Pastry chef', 'Delivery driver'] },
  { name: 'Spa', emoji: '🧖', roles: ['Massage therapist', 'Receptionist', 'Relaxing guest', 'Yoga teacher', 'Sauna fan', 'Nail artist'] },
  { name: 'Football Stadium', emoji: '🏟️', roles: ['Star player', 'Referee', 'Coach', 'Mascot', 'Snack seller', 'Commentator'] },
  { name: 'Art Studio', emoji: '🎨', roles: ['Painter', 'Model', 'Sculptor', 'Art buyer', 'Student', 'Gallery owner'] },
  { name: 'Mountain Cabin', emoji: '🏔️', roles: ['Park ranger', 'Hiker', 'Fishing fan', 'Campfire storyteller', 'Birdwatcher', 'Lost tourist'] },
  { name: 'TV Game Show', emoji: '📺', roles: ['Host', 'Contestant', 'Studio audience member', 'Producer', 'Camera operator', 'Prize model'] },
  { name: 'Dinosaur Dig', emoji: '🦕', roles: ['Paleontologist', 'Student volunteer', 'Truck driver', 'Journalist', 'Museum buyer', 'Camp cook'] },
  { name: 'Shopping Mall', emoji: '🛍️', roles: ['Shop assistant', 'Security guard', 'Teen shopper', 'Food court cook', 'Mall Santa', 'Window shopper'] },
];
