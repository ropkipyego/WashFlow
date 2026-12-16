insert into public.services(business_id,name,description,default_price,category,allow_price_override,is_active,sort_order)
select '990c8e04-4497-452e-92d2-5b16edb25b61'::uuid,v.name,v.description,v.price,v.category,false,true,v.sort_order
from (values
 ('Basic exterior wash','Exterior body wash, rinse and dry.',300::numeric,'Exterior',10),
 ('Full wash','Exterior wash, interior vacuum and dashboard wipe.',500::numeric,'Wash packages',20),
 ('SUV / 4x4 full wash','Full exterior and interior wash for SUVs and 4x4 vehicles.',700::numeric,'Wash packages',30),
 ('Interior vacuum','Seat, carpet and cabin vacuuming.',250::numeric,'Interior',40),
 ('Mat cleaning','Wash and dry removable floor mats.',150::numeric,'Interior',50),
 ('Engine bay cleaning','Careful engine bay degreasing and wipe-down.',500::numeric,'Detailing',60),
 ('Underbody wash','Undercarriage rinse and mud removal.',300::numeric,'Exterior',70),
 ('Tyre shine','Tyre cleaning and dressing.',100::numeric,'Finishing',80),
 ('Wax and polish','Paint-safe wax application and hand buff.',1500::numeric,'Detailing',90),
 ('Interior detailing','Deep interior clean, plastics, seats and carpets.',2500::numeric,'Detailing',100),
 ('Exterior detailing','Paint decontamination and exterior finish.',3000::numeric,'Detailing',110),
 ('Full vehicle detailing','Complete interior and exterior detailing package.',5000::numeric,'Detailing',120)
) as v(name,description,price,category,sort_order)
where not exists(select 1 from public.services s where s.business_id='990c8e04-4497-452e-92d2-5b16edb25b61'::uuid and lower(s.name)=lower(v.name));
