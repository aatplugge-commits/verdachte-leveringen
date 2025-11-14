# éénmalig instellen
git config --global user.name "Jouw Naam"
git config --global user.email "jij@example.com"

# in projectmap
git init
git add .
git commit -m "Eerste commit"
git branch -M main
git remote add origin https://github.com/jegebruikersnaam/je-repo.git
git push -u origin main
