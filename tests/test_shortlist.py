"""The shortlist rules: VP/Director level + a named data tool + India."""
import unittest
import quality, scanner

LONG=' Responsibilities include stakeholder management.'*10

class LevelTests(unittest.TestCase):
    def level(self,title,description=''):return quality.level_of(title,description)[0]
    def test_wanted_titles(self):
        for title,level in [('Vice President - Data Science','VP'),('Data Analytics Lead, VP','VP'),('Lead Engineer_Vice President_Mumbai','VP'),
            ('AVP, Regulatory Reporting','AVP'),('Assistant Vice President','AVP'),('Associate Vice-President, MIS','AVP'),('Assitant Vice President, KYC','AVP'),('Deputy Vice President','AVP'),
            ('SVP Analytics','SVP / EVP'),('Senior Vice President','SVP / EVP'),('Director Analytics','Director'),('Sr Director, BI','Director'),('Associate Director - Risk','Associate Director'),
            ('Managing Director','Managing / Executive Director'),('Executive Director, Data','Managing / Executive Director'),('Head of Analytics','Head'),('Global Head, Reporting','Head')]:
            self.assertEqual(self.level(title),level,title)
    def test_unwanted_titles(self):
        for title in ['Executive Assistant to Director','EA to Vice President','Secretary to the Managing Director','Senior Manager Analytics','Data Analyst','Creative Director','Art Director','Branch Head','Headcount Analyst','Internship - Office of the Director','VPN Engineer','Directory Services Engineer']:
            self.assertEqual(self.level(title),'',title)
    def test_grade_stated_in_description(self):
        self.assertEqual(quality.level_of('Credit Officer','Corporate Title: Vice President. Location: Pune'),('VP','description'))
        self.assertEqual(quality.level_of('Model Lead','Assistant Vice President Expectations'),('AVP','description'))
        self.assertEqual(self.level('Analyst','You will report to the Vice President and support the Director.'),'')

class ToolTests(unittest.TestCase):
    def test_each_requested_tool(self):
        for text,tool in [('Python required','Python'),('strong SQL skills','SQL'),('PL/SQL','SQL'),('SAS programming','SAS'),('Power BI reports','Power BI'),('PowerBI','Power BI'),('Tableau','Tableau'),
            ('build dashboards','Dashboarding'),('dashboarding experience','Dashboarding'),('Advanced Excel','Advanced Excel'),('advanced MS Excel','Advanced Excel'),('Excel (Advanced)','Advanced Excel'),('pivot tables','Advanced Excel'),('financial models in Excel','Advanced Excel'),('Excel macros and VBA','VBA'),
            ('Python, R and SQL','R'),('R programming','R'),('Alteryx','Alteryx'),('QlikView','Qlik')]:
            self.assertIn(tool,quality.tools_in(text),text)
    def test_lookalikes_do_not_count(self):
        for text in ['Excel in a fast-paced environment','You will excel at advanced negotiation','MS Office (Word, Excel, PowerPoint)','SaaS products','R&D budget','SAS 70 audit','Sparkling personality','spark innovation','nosqlish','pythonic']:
            self.assertEqual(quality.tools_in(text),[],text)

class QualifyTests(unittest.TestCase):
    def gates(self,**job):return quality.assess(dict({'title':'Vice President, Operations','location':'Pune, India','description':'Uses SQL daily'},**job))['gates']
    def test_all_three_rules_needed(self):
        self.assertTrue(all(self.gates().values()))
        self.assertFalse(self.gates(description='No tools here')['tools'])
        self.assertFalse(self.gates(title='Manager')['level'])
        self.assertFalse(self.gates(location='London, UK')['india'])
    def test_not_limited_to_credit_risk(self):
        for title in ['VP Marketing','Director, Supply Chain','Vice President, HR Analytics','AVP Finance']:self.assertTrue(all(self.gates(title=title).values()),title)
    def test_location(self):
        for place in ['MH, IN','Mumbai, India','Bengaluru','Hyderabad, Telangana, India','1401-G-India: Hyderabad']:self.assertTrue(quality.in_india(place),place)
        for place in ['Hyderabad, Texas, USA','London, GB','Indianapolis, IN, USA','Dublin','']:self.assertFalse(quality.in_india(place),place)
    def test_ranking_prefers_more_tools_but_never_excludes(self):
        def points(tools):
            job={'title':'VP Analytics','company':'X','location':'Pune','description':tools+LONG};return scanner.score(job,quality.assess(job))['match_score']
        self.assertGreater(points('Python SQL SAS'),points('dashboards'));self.assertIsInstance(points('dashboards'),int)
if __name__=='__main__':unittest.main()
