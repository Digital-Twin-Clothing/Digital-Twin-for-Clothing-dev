import os
import sys

# The ML1 scripts are plain files in ml1/, not a package
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
